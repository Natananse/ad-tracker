import { db } from "@repo/database";
import { z } from "zod";
import {
	campaignAmount,
	campaignCurrency,
	campaignLabel,
} from "../tracking/attribution/campaign-constraints.mjs";
import { seal, tokenContext, unseal } from "./crypto";
import { getAdapter } from "./registry";
import { publishWindow } from "./store";
import { ConnectorError, type SyncRange, type Tokens } from "./types";

const day = 86_400_000;
const leaseTime = 5 * 60_000;
const fact = z.object({
	key: z.string().min(1).max(512),
	date: z.iso.date(),
	currency: campaignCurrency,
	channel: campaignLabel,
	campaign: campaignLabel,
	campaignId: campaignLabel.optional(),
	sales: campaignAmount,
	refunds: campaignAmount,
	spend: campaignAmount.nullable(),
	costs: campaignAmount.nullable(),
	orders: z.int().min(0).max(2_147_483_647),
	clicks: campaignAmount,
});

function initialStart(end: Date) {
	return Date.parse(end.toISOString().slice(0, 10)) - 89 * day;
}

export async function syncConnection(id: string) {
	const now = new Date();
	const lease = crypto.randomUUID();
	const connection = await db.$transaction(async (tx) => {
		const [claimed] = await tx.connection.updateManyAndReturn({
			where: {
				id,
				nextSyncAt: { lte: now },
				status: { not: "needs_reconnect" },
				OR: [{ syncLease: null }, { leaseUntil: { lt: now } }],
			},
			data: {
				status: "syncing",
				syncLease: lease,
				leaseUntil: new Date(now.getTime() + leaseTime),
				lastError: null,
			},
		});
		if (claimed) {
			await tx.connectionSyncPage.deleteMany({
				where: { connectionId: id, lease: { not: lease } },
			});
		}
		return claimed;
	});
	if (!connection) {
		return;
	}
	const owned = { id, syncLease: lease };
	try {
		const adapter = getAdapter(connection.provider);
		if (!adapter) {
			throw new Error("Unknown provider.");
		}
		const account = {
			id: connection.externalAccountId,
			name: connection.accountName,
		};
		const context = (kind: "access" | "refresh") =>
			tokenContext(
				connection.workspaceId,
				connection.provider,
				account.id,
				kind,
			);
		let tokens: Tokens = {
			accessToken: unseal(
				connection.encryptedAccessToken,
				context("access"),
			),
			refreshToken: connection.encryptedRefreshToken
				? unseal(connection.encryptedRefreshToken, context("refresh"))
				: undefined,
			expiresAt: connection.expiresAt ?? undefined,
			scopes: connection.scopes,
		};
		if (
			tokens.expiresAt &&
			tokens.expiresAt.getTime() <=
				Date.now() + (tokens.refreshToken ? leaseTime : 0)
		) {
			tokens = await adapter.refreshToken(account, tokens);
			const refreshed = await db.connection.updateMany({
				where: owned,
				data: {
					encryptedAccessToken: seal(
						tokens.accessToken,
						context("access"),
					),
					encryptedRefreshToken: tokens.refreshToken
						? seal(tokens.refreshToken, context("refresh"))
						: null,
					expiresAt: tokens.expiresAt ?? null,
					scopes: tokens.scopes,
				},
			});
			if (!refreshed.count) {
				return;
			}
		}

		const backfill =
			connection.backfillUntil ??
			(connection.syncedThrough === null ? now : null);
		const target = backfill ?? now;
		let cursor =
			connection.syncedThrough?.getTime() ?? initialStart(target);
		// A long run resumes at the last fully published window on the next worker tick.
		do {
			const until = Math.min(cursor + 7 * day, target.getTime());
			// Revisit late ad metrics and Shopify journey data, which can arrive up to 48 hours after an order.
			const since = backfill ? cursor : cursor - 3 * day;
			const range: SyncRange = {
				since: new Date(since).toISOString(),
				until: new Date(until).toISOString(),
				initial: Boolean(backfill),
				backfillSince: backfill
					? new Date(initialStart(backfill)).toISOString()
					: undefined,
			};
			for await (const page of adapter.fetchData(
				account,
				tokens,
				range,
			)) {
				const rows = page.map((row) => fact.parse(row));
				const staged = await db.$transaction(async (tx) => {
					const lock = await tx.connection.updateMany({
						where: owned,
						data: { leaseUntil: new Date(Date.now() + leaseTime) },
					});
					if (!lock.count) {
						return false;
					}
					if (rows.length) {
						await tx.connectionSyncPage.create({
							data: { connectionId: id, lease, rows },
						});
					}
					return true;
				});
				if (!staged) {
					return;
				}
			}

			const finished = until >= target.getTime();
			const pause = !finished && Date.now() - now.getTime() > 90_000;
			const published = await db.$transaction(
				async (tx) => {
					const [current] = await tx.connection.updateManyAndReturn({
						where: owned,
						data: { leaseUntil: new Date(Date.now() + leaseTime) },
						select: { requestedAt: true },
					});
					if (!current) {
						return false;
					}
					await publishWindow(tx, id, lease, adapter.kind, range);
					const requestedAgain =
						current.requestedAt && current.requestedAt > now;
					await tx.connection.update({
						where: { id },
						data: {
							syncedThrough: new Date(until),
							backfillUntil: finished ? null : backfill,
							lastSyncedAt: finished ? new Date() : undefined,
							requestedAt:
								finished && !requestedAgain ? null : undefined,
							nextSyncAt:
								finished && !requestedAgain
									? new Date(Date.now() + 3 * 60 * 60_000)
									: new Date(),
							// A paused backfill remains visibly syncing and is eligible for the next tick.
							status: finished ? "active" : "syncing",
							...(finished || pause
								? { syncLease: null, leaseUntil: null }
								: {}),
						},
					});
					return true;
				},
				{ timeout: 60_000 },
			);
			if (!published || finished || pause) {
				return;
			}
			cursor = until;
		} while (cursor < target.getTime());
	} catch (error) {
		const reconnect =
			error instanceof ConnectorError && error.code === "needs_reconnect";
		// Only fixed messages are persisted. Remote error bodies can contain credentials.
		await db.connection.updateMany({
			where: owned,
			data: {
				status: reconnect ? "needs_reconnect" : "error",
				syncLease: null,
				leaseUntil: null,
				lastError: reconnect
					? "Permission expired or was revoked. Reconnect this account."
					: error instanceof ConnectorError &&
							error.code === "setup_required"
						? "Provider setup or reporting approval is required. Check the platform settings."
						: "Sync could not finish. Check provider access and retry.",
				nextSyncAt: new Date(Date.now() + 15 * 60_000),
			},
		});
		await db.connectionSyncPage.deleteMany({
			where: { connectionId: id, lease },
		});
	}
}

export async function syncDueConnections() {
	const now = new Date();
	await db.connectionAuthorization.deleteMany({
		where: { expiresAt: { lt: now } },
	});
	const due = await db.connection.findMany({
		where: {
			nextSyncAt: { lte: now },
			status: { not: "needs_reconnect" },
			OR: [{ syncLease: null }, { leaseUntil: { lt: now } }],
		},
		orderBy: { nextSyncAt: "asc" },
		take: 4,
		select: { id: true },
	});
	await Promise.all(due.map((row) => syncConnection(row.id)));
	return due.length;
}
