import "server-only";
import { getAdapter } from "@repo/api/modules/connections/registry";
import { workspaceKey } from "@repo/api/modules/connections/types";
import {
	readWorkspaceReport,
	resolveWorkspaceReport,
} from "@repo/api/modules/tracking/read-report";
import { workspaceAccess } from "@repo/api/modules/tracking/workspace-access";
import { db } from "@repo/database";
import { getSession } from "@saas/auth/lib/server";
import { redirect } from "next/navigation";
import {
	currencyMetrics,
	type DashboardOrderData,
	type DashboardPeriod,
	dashboardSourceAvailability,
} from "./metrics";

export async function getDashboardData(
	organizationId?: string,
	period: DashboardPeriod = "all",
) {
	const session = await getSession();
	if (!session) {
		redirect("/auth/login");
	}
	const { connections, saved, source, canEdit } = await db.$transaction(
		async (tx) => {
			const { scope, canEdit } = await workspaceAccess(
				tx,
				session.user.id,
				organizationId,
				false,
			);
			const connections = await tx.connection.findMany({
				where: { workspaceId: workspaceKey(scope) },
				orderBy: [
					{ provider: "asc" },
					{ accountName: "asc" },
					{ id: "asc" },
				],
				select: {
					id: true,
					provider: true,
					accountName: true,
					status: true,
					requestedAt: true,
					lastSyncedAt: true,
				},
			});
			const source = connections.length ? "connected" : "import";
			const saved = await readWorkspaceReport(tx, scope, source);
			return { connections, saved, source, canEdit } as const;
		},
		{ isolationLevel: "RepeatableRead", timeout: 30_000 },
	);
	const report = resolveWorkspaceReport(saved);
	const accounts = connections.map(
		({ requestedAt, lastSyncedAt, ...account }) => ({
			...account,
			kind: getAdapter(account.provider)?.kind,
			status:
				account.status === "active" && requestedAt
					? "syncing"
					: account.status,
			lastSyncedAt: lastSyncedAt?.toISOString() ?? null,
		}),
	);
	const availability = dashboardSourceAvailability(source, accounts);
	let orderData: DashboardOrderData = null;
	if (report.attribution && report.attributionSource) {
		orderData = {
			currency: report.attributionSource.snapshot.currency,
			evidence: report.attribution.evidence,
		};
	} else if (source === "connected" && availability.hasOrderData) {
		orderData = "connected";
	}
	return {
		source,
		canEdit,
		accounts,
		...availability,
		currencies: currencyMetrics(report.rows, period, { orderData }),
	};
}

export type DashboardData = Awaited<ReturnType<typeof getDashboardData>>;
