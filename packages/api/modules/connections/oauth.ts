import { ORPCError } from "@orpc/server";
import { type CampaignReportScope, db, type Prisma } from "@repo/database";
import { workspaceAccess } from "../tracking/workspace-access";
import { seal, tokenContext, unseal } from "./crypto";
import { newState, STATE_TTL_SECONDS, stateId, stateIsUsable } from "./state";
import {
	type Authorization,
	type ProviderAccount,
	type Tokens,
	workspaceKey,
} from "./types";

export interface Actor {
	userId: string;
	sessionId: string;
}

export type Workspace = Awaited<ReturnType<typeof access>>;

async function access(
	tx: Prisma.TransactionClient,
	userId: string,
	organizationId: string | undefined,
	edit: boolean,
) {
	const { scope, canEdit } = await workspaceAccess(
		tx,
		userId,
		organizationId,
		edit,
	);
	const organization = organizationId
		? await tx.organization.findUniqueOrThrow({
				where: { id: organizationId },
				select: { slug: true },
			})
		: null;
	if (organization && !organization.slug) {
		throw new ORPCError("PRECONDITION_FAILED");
	}
	const reportPath = organization?.slug
		? `/app/${encodeURIComponent(organization.slug)}/reports/campaigns`
		: "/app/reports/campaigns";
	return { scope, workspaceId: workspaceKey(scope), canEdit, reportPath };
}

export function inWorkspace<T>(
	actor: Actor,
	organizationId: string | undefined,
	edit: boolean,
	action: (tx: Prisma.TransactionClient, workspace: Workspace) => Promise<T>,
) {
	return db.$transaction(async (tx) => {
		const workspace = await access(tx, actor.userId, organizationId, edit);
		return action(tx, workspace);
	});
}

function organizationFromKey(workspaceId: string, userId: string) {
	if (workspaceId === workspaceKey({ userId })) {
		return undefined;
	}
	if (workspaceId.startsWith("org:")) {
		return workspaceId.slice(4);
	}
	throw new ORPCError("FORBIDDEN");
}

export async function startAuthorization(
	tx: Prisma.TransactionClient,
	actor: Actor,
	workspaceId: string,
	provider: string,
	shop?: string,
) {
	// This lock serializes check-and-insert across all app instances for this user.
	await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(58216, hashtext(${actor.userId}))`;
	const now = new Date();
	await tx.connectionAuthorization.deleteMany({
		where: { expiresAt: { lte: now } },
	});
	const attempts = await tx.connectionAuthorization.count({
		where: {
			userId: actor.userId,
			createdAt: {
				gt: new Date(now.getTime() - STATE_TTL_SECONDS * 1000),
			},
		},
	});
	if (attempts >= 10) {
		throw new ORPCError("TOO_MANY_REQUESTS");
	}
	const nonce = newState();
	await tx.connectionAuthorization.create({
		data: {
			id: stateId(nonce, actor.sessionId),
			userId: actor.userId,
			workspaceId,
			provider,
			shop,
			expiresAt: new Date(now.getTime() + STATE_TTL_SECONDS * 1000),
		},
	});
	return nonce;
}

export async function claimAuthorization(
	actor: Actor,
	provider: string,
	nonce: string,
) {
	const id = stateId(nonce, actor.sessionId);
	return db.$transaction(async (tx) => {
		const pending = await tx.connectionAuthorization.findUnique({
			where: { id },
		});
		const now = new Date();
		if (!pending || !stateIsUsable(pending, actor.userId, provider, now)) {
			return null;
		}
		const organizationId = organizationFromKey(
			pending.workspaceId,
			actor.userId,
		);
		const workspace = await access(tx, actor.userId, organizationId, true);
		const claimed = await tx.connectionAuthorization.updateMany({
			where: {
				id,
				userId: actor.userId,
				provider,
				consumedAt: null,
				expiresAt: { gt: now },
			},
			data: { consumedAt: now },
		});
		return claimed.count
			? { id, workspace, organizationId, shop: pending.shop ?? undefined }
			: null;
	});
}

function pendingContext(id: string, workspaceId: string) {
	return JSON.stringify(["connection-selection", id, workspaceId]);
}

export async function holdSelection(
	tx: Prisma.TransactionClient,
	id: string,
	workspaceId: string,
	grant: Authorization,
) {
	const saved = await tx.connectionAuthorization.updateMany({
		where: {
			id,
			workspaceId,
			consumedAt: { not: null },
			expiresAt: { gt: new Date() },
		},
		data: {
			encryptedGrant: seal(
				JSON.stringify(grant),
				pendingContext(id, workspaceId),
			),
		},
	});
	return saved.count === 1;
}

export async function pendingSelection(
	tx: Prisma.TransactionClient,
	actor: Actor,
	workspaceId: string,
	nonce: string | undefined,
) {
	if (!nonce) {
		return null;
	}
	const id = stateId(nonce, actor.sessionId);
	const record = await tx.connectionAuthorization.findFirst({
		where: {
			id,
			userId: actor.userId,
			workspaceId,
			expiresAt: { gt: new Date() },
			consumedAt: { not: null },
			encryptedGrant: { not: null },
		},
		select: { encryptedGrant: true, provider: true },
	});
	if (!record?.encryptedGrant) {
		return null;
	}
	// Only this service writes/authenticates the serialized grant. Restore its Date field.
	const grant: Authorization = JSON.parse(
		unseal(record.encryptedGrant, pendingContext(id, workspaceId)),
	);
	if (grant.tokens.expiresAt) {
		grant.tokens.expiresAt = new Date(grant.tokens.expiresAt);
	}
	return { id, provider: record.provider, grant };
}

export function saveConnection(
	tx: Prisma.TransactionClient,
	scope: CampaignReportScope,
	provider: string,
	account: ProviderAccount,
	tokens: Tokens,
) {
	const workspaceId = workspaceKey(scope);
	const externalAccountId = account.id;
	const now = new Date();
	const credentials = {
		accountName: account.name,
		encryptedAccessToken: seal(
			tokens.accessToken,
			tokenContext(workspaceId, provider, externalAccountId, "access"),
		),
		encryptedRefreshToken: tokens.refreshToken
			? seal(
					tokens.refreshToken,
					tokenContext(
						workspaceId,
						provider,
						externalAccountId,
						"refresh",
					),
				)
			: null,
		expiresAt: tokens.expiresAt ?? null,
		scopes: tokens.scopes,
		status: "active",
		nextSyncAt: now,
		requestedAt: now,
	};
	return tx.connection.upsert({
		where: {
			workspaceId_provider_externalAccountId: {
				workspaceId,
				provider,
				externalAccountId,
			},
		},
		create: {
			...scope,
			workspaceId,
			provider,
			externalAccountId,
			...credentials,
		},
		update: {
			...credentials,
			syncLease: null,
			leaseUntil: null,
			syncedThrough: null,
			backfillUntil: null,
			lastError: null,
		},
		select: { id: true },
	});
}
