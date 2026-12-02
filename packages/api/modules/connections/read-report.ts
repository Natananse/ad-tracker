import type { CampaignReportScope, Prisma } from "@repo/database";
import { getAdapter } from "./registry";
import { connectedReport, type DailySource } from "./report";
import { workspaceKey } from "./types";

export type ReportAccount = {
	id: string;
	provider: string;
	syncedThrough: Date | null;
};

type StoredDay = Omit<DailySource, "kind" | "clickLabel" | "campaignId"> & {
	connectionId: string;
	campaignId: string | null;
};

export async function readConnectedSources(
	tx: Prisma.TransactionClient,
	scope: CampaignReportScope,
	knownAccounts?: ReportAccount[],
) {
	const workspaceId = workspaceKey(scope);
	const accounts = knownAccounts ?? await tx.connection.findMany({
		where: { workspaceId },
		select: { id: true, provider: true, syncedThrough: true },
		orderBy: { id: "asc" },
	});
	// Read the flat daily facts directly. float8 represents every supported safe integer exactly.
	const days = accounts.length ? await tx.$queryRaw<StoredDay[]>`
		SELECT d.connection_id AS "connectionId", d.campaign_id AS "campaignId",
			d.date, d.currency, d.channel, d.campaign, d.orders,
			d.sales::float8 AS sales, d.refunds::float8 AS refunds, d.clicks::float8 AS clicks,
			d.spend::float8 AS spend, d.costs::float8 AS costs
		FROM connection_day d JOIN connections c ON c.id = d.connection_id
		WHERE c.workspace_id = ${workspaceId}
		ORDER BY d.connection_id
	` : [];
	return { accounts, days };
}

export function resolveConnectedReport({
	accounts,
	days,
}: Awaited<ReturnType<typeof readConnectedSources>>) {
	const adapters = new Map(accounts.map((account) => [account.id, getAdapter(account.provider)]));
	let hasOrderData = accounts.some(account => account.syncedThrough !== null && adapters.get(account.id)?.kind === "orders");
	const sources: DailySource[] = [];
	for (const day of days) {
		const adapter = adapters.get(day.connectionId);
		if (adapter) {
			hasOrderData ||= adapter.kind === "orders";
			sources.push({
				...day,
				kind: adapter.kind,
				clickLabel: adapter.clickLabel,
				campaignId: day.campaignId ?? undefined,
			});
		}
	}
	const rows = connectedReport(sources, hasOrderData);
	return {
		rows,
		attributionSource: null,
		revision: rows.length
			? accounts
					.map((c) => `${c.id}/${c.syncedThrough?.getTime() ?? 0}`)
					.join("|")
			: null,
	};
}
