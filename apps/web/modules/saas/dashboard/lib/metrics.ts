import {
	buildCampaignReport,
	buildCampaignTrend,
	type CampaignDay,
	campaignOverview,
	combinedCostSource,
} from "../../tracking/lib/campaign-report.ts";

const periodDays = { "7d": 7, "14d": 14, "30d": 30, "90d": 90 } as const;
export type DashboardPeriod = keyof typeof periodDays | "all";

export type DashboardOrderData =
	| "connected"
	| { currency: string; evidence: { date: string; clickId: string | null }[] }
	| null;

export function dashboardPeriod(value: unknown): DashboardPeriod {
	if (typeof value === "string" && Object.hasOwn(periodDays, value)) {
		return value as keyof typeof periodDays;
	}
	return "all";
}

export function dashboardSourceAvailability(
	source: "connected" | "import",
	accounts: {
		kind: "orders" | "ads" | undefined;
		lastSyncedAt: string | null;
	}[],
) {
	function hasData(kind: "orders" | "ads") {
		if (source === "import") {
			return true;
		}
		const sources = accounts.filter((account) => account.kind === kind);
		return (
			sources.length > 0 &&
			sources.every((account) => account.lastSyncedAt !== null)
		);
	}
	return { hasOrderData: hasData("orders"), hasSpendData: hasData("ads") };
}

function orderCoverage(
	data: DashboardOrderData,
	rows: CampaignDay[],
	currency: string,
	withinPeriod: (date: string) => boolean,
) {
	if (data === "connected") {
		let totalOrders = 0;
		let unmatchedOrders = 0;
		for (const row of rows) {
			if (!withinPeriod(row.date)) {
				continue;
			}
			if (row.orders == null) {
				return null;
			}
			totalOrders += row.orders;
			if (
				row.channel === "Unattributed" &&
				row.campaign === "Unattributed"
			) {
				unmatchedOrders += row.orders;
			}
		}
		return { totalOrders, unmatchedOrders };
	}
	if (data?.currency !== currency) {
		return null;
	}
	const orders = data.evidence.filter((order) => withinPeriod(order.date));
	return {
		totalOrders: orders.length,
		unmatchedOrders: orders.filter((order) => order.clickId === null)
			.length,
	};
}

export function currencyMetrics(
	rows: CampaignDay[],
	period: DashboardPeriod,
	{
		today = new Date(),
		orderData = null,
	}: { today?: Date; orderData?: DashboardOrderData } = {},
) {
	let start = "";
	let end = "";
	if (period !== "all") {
		const firstDay = new Date(today);
		firstDay.setUTCDate(firstDay.getUTCDate() - periodDays[period] + 1);
		start = firstDay.toISOString().slice(0, 10);
		end = today.toISOString().slice(0, 10);
	}

	const withinPeriod = (date: string) =>
		(!start || date >= start) && (!end || date <= end);
	const groups = Map.groupBy(rows, (row) => row.currency);
	return [...groups.entries()]
		.sort(([a], [b]) => a.localeCompare(b))
		.map(([currency, currencyRows]) => {
			const filter = { currency, start, end };
			const campaigns = buildCampaignReport(currencyRows, filter).sort(
				(a, b) => b.netRevenue - a.netRevenue,
			);
			return {
				currency,
				coverage: orderCoverage(
					orderData,
					currencyRows,
					currency,
					withinPeriod,
				),
				summary: campaignOverview(campaigns),
				costSource: combinedCostSource(campaigns),
				trend: buildCampaignTrend(currencyRows, filter),
				campaigns,
			};
		});
}
