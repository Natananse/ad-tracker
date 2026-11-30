import { ORPCError } from "@orpc/server";
import { auth } from "@repo/auth";
import { getBaseUrl } from "@repo/utils";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { deleteCookie, getSignedCookie, setSignedCookie } from "hono/cookie";
import { z } from "zod";
import {
	type Actor,
	claimAuthorization,
	holdSelection,
	inWorkspace,
	pendingSelection,
	saveConnection,
	startAuthorization,
} from "./oauth";
import { getAdapter, listAdapters } from "./registry";
import { providerSetup } from "./setup";
import { STATE_TTL_SECONDS, stateMatchesCookie, validNonce } from "./state";
import { syncConnection } from "./sync";
import { ConnectorError } from "./types";

export type ConnectionEnvironment = {
	Bindings: { after: (work: () => Promise<void>) => void };
	Variables: { actor: Actor };
};
type RouteContext = Context<ConnectionEnvironment>;

const id = z.string().min(1).max(200);
const scope = z.strictObject({ organizationId: id.optional() });
const selection = scope.extend({ accountId: id });
const grantCookie = "connection-pick";
const personalReport = "/app/reports/campaigns";

function cookieOptions() {
	return {
		httpOnly: true,
		sameSite: "Lax" as const,
		secure: new URL(getBaseUrl()).protocol === "https:",
		path: "/api/connections",
	};
}

function cookieSecret() {
	const secret = process.env.BETTER_AUTH_SECRET;
	if (!secret) {
		throw new Error("Authentication is not configured.");
	}
	return secret;
}

async function getNonce(c: RouteContext, name: string) {
	const value = await getSignedCookie(c, cookieSecret(), name);
	return typeof value === "string" && validNonce(value) ? value : undefined;
}

function storeNonce(c: RouteContext, name: string, nonce: string) {
	return setSignedCookie(c, name, nonce, cookieSecret(), {
		...cookieOptions(),
		maxAge: STATE_TTL_SECONDS,
	});
}

function report(
	c: RouteContext,
	path: string,
	provider: string,
	result: string,
) {
	return c.redirect(
		`${path}?${new URLSearchParams({ connection: result, provider })}`,
		303,
	);
}

function trigger(c: RouteContext, connectionId: string) {
	// nextSyncAt is committed first. The scheduled worker can recover an interrupted invocation.
	c.env?.after?.(() => syncConnection(connectionId));
}

async function json<T>(c: RouteContext, schema: z.ZodType<T>): Promise<T> {
	if (
		c.req.header("content-type")?.split(";")[0].trim() !==
		"application/json"
	) {
		throw new ORPCError("BAD_REQUEST");
	}
	const data = schema.safeParse(await c.req.json().catch(() => null));
	if (!data.success) {
		throw new ORPCError("BAD_REQUEST");
	}
	return data.data;
}

function queryOrganization(c: RouteContext) {
	const values = c.req.queries("organizationId");
	if (!values) {
		return undefined;
	}
	if (values.length !== 1 || !id.safeParse(values[0]).success) {
		throw new ORPCError("BAD_REQUEST");
	}
	return values[0];
}

export const connectionRoutes = new Hono<ConnectionEnvironment>();

connectionRoutes.onError((error, c) => {
	if (error instanceof ORPCError) {
		switch (error.code) {
			case "PRECONDITION_FAILED":
				return c.json(
					{
						error: "Set up the organization's URL before connecting an account.",
					},
					412,
				);
			case "FORBIDDEN":
				return c.json(
					{
						error: "You do not have permission to manage these connections.",
					},
					403,
				);
			case "NOT_FOUND":
				return c.json(
					{ error: "Connection not found in this workspace." },
					404,
				);
			case "BAD_REQUEST":
				return c.json(
					{ error: "Check the connection details and try again." },
					400,
				);
			case "TOO_MANY_REQUESTS":
				c.header("Retry-After", String(STATE_TTL_SECONDS));
				return c.json(
					{
						error: "Too many connection attempts. Try again in ten minutes.",
					},
					429,
				);
		}
	}
	return c.json(
		{ error: "The connection request could not be completed. Try again." },
		500,
	);
});

connectionRoutes.use("*", async (c, next) => {
	c.header("Cache-Control", "private, no-store");
	c.header("Referrer-Policy", "no-referrer");
	const session = await auth.api.getSession({
		headers: c.req.raw.headers,
		query: { disableCookieCache: true },
	});
	if (!session) {
		if (c.req.path.endsWith("/callback")) {
			return c.redirect(`${personalReport}?connection=expired`, 303);
		}
		return c.json({ error: "Sign in to manage your connections." }, 401);
	}
	c.set("actor", { userId: session.user.id, sessionId: session.session.id });
	if (
		c.req.method === "POST" &&
		c.req.header("Origin") !== new URL(getBaseUrl()).origin
	) {
		return c.json(
			{ error: "Open the report to manage your connections." },
			403,
		);
	}
	await next();
});
connectionRoutes.use(
	"*",
	bodyLimit({
		maxSize: 4096,
		onError: (c) => c.json({ error: "Request too large." }, 413),
	}),
);

connectionRoutes.get("/", async (c) => {
	const actor = c.get("actor");
	const nonce = await getNonce(c, grantCookie);
	const result = await inWorkspace(
		actor,
		queryOrganization(c),
		false,
		async (tx, workspace) => {
			const connections = await tx.connection.findMany({
				where: { workspaceId: workspace.workspaceId },
				orderBy: [
					{ provider: "asc" },
					{ accountName: "asc" },
					{ id: "asc" },
				],
				select: {
					id: true,
					provider: true,
					externalAccountId: true,
					accountName: true,
					status: true,
					requestedAt: true,
					lastSyncedAt: true,
					lastError: true,
				},
			});
			const pending = workspace.canEdit
				? await pendingSelection(
						tx,
						actor,
						workspace.workspaceId,
						nonce,
					)
				: null;
			const adapters = listAdapters();
			return {
				connections: connections.map(
					({ requestedAt, ...connection }) => ({
						...connection,
						status:
							connection.status === "active" && requestedAt
								? "syncing"
								: connection.status,
					}),
				),
				canEdit: workspace.canEdit,
				providers: adapters.map((adapter) => adapter.id),
				providerSetup: Object.fromEntries(
					adapters.map((adapter) => [
						adapter.id,
						providerSetup(adapter),
					]),
				),
				shopifyHistoryDays:
					process.env.SHOPIFY_READ_ALL_ORDERS === "true" ? 90 : 60,
				pendingAccounts: pending?.grant.accounts ?? [],
				pendingProvider: pending?.provider ?? null,
			};
		},
	);
	return c.json(result);
});

connectionRoutes.get("/:provider/connect", async (c) => {
	const adapter = getAdapter(c.req.param("provider"));
	if (!adapter) {
		return c.json({ error: "Unknown connection provider." }, 404);
	}
	if (c.req.header("Sec-Fetch-Site") === "cross-site") {
		return c.json(
			{ error: "Start the connection from your campaign report." },
			403,
		);
	}
	const actor = c.get("actor");
	const shopValues = c.req.queries("shop");
	if (shopValues && (shopValues.length !== 1 || shopValues[0].length > 253)) {
		throw new ORPCError("BAD_REQUEST");
	}
	const shop = shopValues?.[0]?.trim().toLowerCase();
	const result = await inWorkspace(
		actor,
		queryOrganization(c),
		true,
		async (tx, workspace) => {
			if (!providerSetup(adapter).available) {
				return {
					url: null,
					path: workspace.reportPath,
					reason: "setup_required",
				};
			}
			const nonce = await startAuthorization(
				tx,
				actor,
				workspace.workspaceId,
				adapter.id,
				shop,
			);
			try {
				return {
					url: adapter.getAuthUrl({ state: nonce, shop }),
					nonce,
					path: workspace.reportPath,
				};
			} catch (error) {
				if (!(error instanceof ConnectorError)) {
					throw error;
				}
				return {
					url: null,
					path: workspace.reportPath,
					reason:
						error.code === "setup_required"
							? "setup_required"
							: "error",
				};
			}
		},
	);
	if (!result.url) {
		return report(c, result.path, adapter.id, result.reason ?? "error");
	}
	await storeNonce(c, `connection-state-${adapter.id}`, result.nonce);
	return c.redirect(result.url);
});

connectionRoutes.get("/:provider/callback", async (c) => {
	const adapter = getAdapter(c.req.param("provider"));
	if (!adapter) {
		return c.json({ error: "Unknown connection provider." }, 404);
	}
	const params = new URL(c.req.url).searchParams;
	const actor = c.get("actor");
	const cookieName = `connection-state-${adapter.id}`;
	const nonce = await getNonce(c, cookieName);
	const unique = new Set(params.keys()).size === [...params.keys()].length;
	if (!nonce || !unique || !stateMatchesCookie(params.get("state"), nonce)) {
		return report(c, personalReport, adapter.id, "expired");
	}
	deleteCookie(c, cookieName, cookieOptions());
	let path = personalReport;
	try {
		const claimed = await claimAuthorization(actor, adapter.id, nonce);
		if (!claimed) {
			return report(c, path, adapter.id, "expired");
		}
		path = claimed.workspace.reportPath;
		if (params.has("error")) {
			return report(
				c,
				path,
				adapter.id,
				[
					"unauthorized_scope_error",
					"invalid_scope",
					"unauthorized_client",
				].includes(params.get("error") ?? "")
					? "setup_required"
					: params.get("error") === "access_denied"
						? "denied"
						: "error",
			);
		}
		const grant = await adapter.handleCallback(params, {
			state: nonce,
			shop: claimed.shop,
		});
		if (grant.accounts.length === 0) {
			return report(c, path, adapter.id, "no_accounts");
		}
		if (grant.accounts.length === 1) {
			await adapter.verifyAccount?.(grant.accounts[0], grant.tokens);
		}
		const saved = await inWorkspace(
			actor,
			claimed.organizationId,
			true,
			async (tx, workspace) => {
				if (grant.accounts.length === 1) {
					return saveConnection(
						tx,
						workspace.scope,
						adapter.id,
						grant.accounts[0],
						grant.tokens,
					);
				}
				return (await holdSelection(
					tx,
					claimed.id,
					workspace.workspaceId,
					grant,
				))
					? "choose_account"
					: "expired";
			},
		);
		if (typeof saved === "string") {
			if (saved === "choose_account") {
				await storeNonce(c, grantCookie, nonce);
			}
			return report(c, path, adapter.id, saved);
		}
		trigger(c, saved.id);
		return report(c, path, adapter.id, "connected");
	} catch (error) {
		let result = "error";
		if (
			error instanceof ConnectorError &&
			error.code === "setup_required"
		) {
			result = "setup_required";
		}
		if (
			error instanceof ConnectorError &&
			error.code === "needs_reconnect"
		) {
			result = "denied";
		}
		if (error instanceof ORPCError && error.code === "FORBIDDEN") {
			result = "forbidden";
		}
		return report(c, path, adapter.id, result);
	}
});

connectionRoutes.post("/:provider/select", async (c) => {
	const adapter = getAdapter(c.req.param("provider"));
	if (!adapter) {
		return c.json({ error: "Unknown connection provider." }, 404);
	}
	const { organizationId, accountId } = await json(c, selection);
	const actor = c.get("actor");
	const nonce = await getNonce(c, grantCookie);
	const selectionExpired = () => {
		deleteCookie(c, grantCookie, cookieOptions());
		return c.json(
			{
				error: "Account selection expired. Connect again to choose an account.",
			},
			409,
		);
	};
	const selected = await inWorkspace(
		actor,
		organizationId,
		true,
		async (tx, workspace) => {
			const pending = await pendingSelection(
				tx,
				actor,
				workspace.workspaceId,
				nonce,
			);
			if (!pending || pending.provider !== adapter.id) {
				return null;
			}
			const account = pending.grant.accounts.find(
				(entry) => entry.id === accountId,
			);
			if (!account) {
				throw new ORPCError("BAD_REQUEST");
			}
			return { id: pending.id, tokens: pending.grant.tokens, account };
		},
	);
	if (!selected) {
		return selectionExpired();
	}
	// Remote verification must finish before saving, without holding a database transaction.
	try {
		await adapter.verifyAccount?.(selected.account, selected.tokens);
	} catch (error) {
		if (!(error instanceof ConnectorError)) {
			throw error;
		}
		return c.json(
			{
				error:
					error.code === "setup_required"
						? "Provider setup or platform approval is required for this account."
						: "Could not verify reporting access to this account. Check access and try again.",
			},
			422,
		);
	}
	const saved = await inWorkspace(
		actor,
		organizationId,
		true,
		async (tx, workspace) => {
			const claimed = await tx.connectionAuthorization.updateMany({
				where: {
					id: selected.id,
					userId: actor.userId,
					workspaceId: workspace.workspaceId,
					provider: adapter.id,
					encryptedGrant: { not: null },
					expiresAt: { gt: new Date() },
				},
				data: { encryptedGrant: null },
			});
			if (!claimed.count) {
				return null;
			}
			return saveConnection(
				tx,
				workspace.scope,
				adapter.id,
				selected.account,
				selected.tokens,
			);
		},
	);
	if (!saved) {
		return selectionExpired();
	}
	deleteCookie(c, grantCookie, cookieOptions());
	trigger(c, saved.id);
	return c.json({ ok: true });
});

connectionRoutes.post("/:id/sync", async (c) => {
	const { organizationId } = await json(c, scope);
	const connectionId = c.req.param("id");
	if (!id.safeParse(connectionId).success) {
		throw new ORPCError("BAD_REQUEST");
	}
	const now = new Date();
	const queued = await inWorkspace(
		c.get("actor"),
		organizationId,
		true,
		async (tx, workspace) => {
			const where = {
				id: connectionId,
				workspaceId: workspace.workspaceId,
			};
			const updated = await tx.connection.updateMany({
				where: { ...where, status: { not: "needs_reconnect" } },
				data: { nextSyncAt: now, requestedAt: now },
			});
			if (updated.count) {
				return true;
			}
			if (
				!(await tx.connection.findFirst({
					where,
					select: { id: true },
				}))
			) {
				throw new ORPCError("NOT_FOUND");
			}
			return false;
		},
	);
	if (!queued) {
		return c.json({ error: "Reconnect this account before syncing." }, 409);
	}
	trigger(c, connectionId);
	return c.json({ ok: true }, 202);
});

connectionRoutes.post("/:id/disconnect", async (c) => {
	const { organizationId } = await json(c, scope);
	const connectionId = c.req.param("id");
	if (!id.safeParse(connectionId).success) {
		throw new ORPCError("BAD_REQUEST");
	}
	await inWorkspace(
		c.get("actor"),
		organizationId,
		true,
		async (tx, workspace) => {
			const deleted = await tx.connection.deleteMany({
				where: { id: connectionId, workspaceId: workspace.workspaceId },
			});
			if (!deleted.count) {
				throw new ORPCError("NOT_FOUND");
			}
		},
	);
	return c.json({ ok: true });
});
