import type { CampaignReportScope, Prisma } from "@repo/database";
import { getAdapter } from "./registry";
import { connectedReport, type DailySource } from "./report";
import { workspaceKey } from "./types";

export async function readConnectedReport(
	tx: Prisma.TransactionClient,
	scope: CampaignReportScope,
) {
	const connections = await tx.connection.findMany({
		where: { workspaceId: workspaceKey(scope) },
		select: { provider: true, id: true, syncedThrough: true, days: true },
		orderBy: { id: "asc" },
	});
	const days: DailySource[] = [];
	for (const connection of connections) {
		const adapter = getAdapter(connection.provider);
		if (!adapter) {
			continue;
		}
		for (const day of connection.days) {
			days.push({
				...day,
				kind: adapter.kind,
				clickLabel: adapter.clickLabel,
				campaignId: day.campaignId ?? undefined,
				sales: Number(day.sales),
				refunds: Number(day.refunds),
				clicks: Number(day.clicks),
				costs: day.costs === null ? null : Number(day.costs),
				spend: day.spend === null ? null : Number(day.spend),
			});
		}
	}
	const hasOrderData = connections.some(
		(connection) =>
			getAdapter(connection.provider)?.kind === "orders" &&
			(connection.syncedThrough !== null || connection.days.length > 0),
	);
	const rows = connectedReport(days, hasOrderData);
	return {
		rows,
		attributionSource: null,
		revision: rows.length
			? connections
					.map((c) => `${c.id}/${c.syncedThrough?.getTime() ?? 0}`)
					.join("|")
			: null,
	};
}
