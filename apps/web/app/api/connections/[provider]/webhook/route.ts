import { getAdapter } from "@repo/api/modules/connections/registry";
import { syncConnection } from "@repo/api/modules/connections/sync";
import { db } from "@repo/database";
import { after } from "next/server";

export const maxDuration = 300;

export async function POST(
	request: Request,
	{ params }: { params: Promise<{ provider: string }> },
) {
	const adapter = getAdapter((await params).provider);
	if (!adapter?.receiveWebhook) {
		return new Response(null, { status: 404 });
	}
	const result = await adapter.receiveWebhook(request);
	if (result instanceof Response) {
		return result;
	}
	// Reconcile a verified delivery using each workspace's own provider credentials.
	const now = new Date();
	const accounts = await db.connection.updateManyAndReturn({
		where: {
			provider: adapter.id,
			externalAccountId: result.externalAccountId,
			status: { not: "needs_reconnect" },
		},
		data: { requestedAt: now, nextSyncAt: now },
		select: { id: true },
	});
	after(async () => {
		// Other workspaces sharing this provider account remain queued for the scheduled worker.
		await Promise.all(
			accounts.slice(0, 4).map((account) => syncConnection(account.id)),
		);
	});
	return new Response(null, { status: 204 });
}
