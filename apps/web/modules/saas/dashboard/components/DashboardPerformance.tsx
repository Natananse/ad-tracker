import { CampaignComparison } from "@saas/tracking/components/CampaignComparison";
import { CampaignTrend } from "@saas/tracking/components/CampaignTrend";
import { CostSourceLabel } from "@saas/tracking/components/CostSourceLabel";
import { formatMoney } from "@saas/tracking/lib/campaign-report";
import {
	ArrowRightIcon,
	ChartColumnIncreasingIcon,
	CreditCardIcon,
	ReceiptTextIcon,
	WalletIcon,
} from "lucide-react";
import Link from "next/link";
import type { DashboardData } from "../lib/server";

type CurrencyMetrics = DashboardData["currencies"][number];

export function DashboardPerformance({
	metrics,
	hasOrderData,
	hasSpendData,
	source,
	locale,
	reportPath,
}: Pick<DashboardData, "hasOrderData" | "hasSpendData" | "source"> & {
	metrics: CurrencyMetrics;
	locale: string;
	reportPath: string;
}) {
	const { campaigns, costSource, coverage, currency, summary, trend } =
		metrics;
	const connected = source === "connected";
	const financialsAvailable = hasOrderData && hasSpendData;
	const visibleTrend = trend.map((day) => ({
		...day,
		netRevenue: hasOrderData ? day.netRevenue : null,
		spend: hasSpendData ? day.spend : null,
		contribution: financialsAvailable ? day.contribution : null,
	}));
	const comparison = campaigns.map((row) => ({
		channel: row.channel,
		campaign: row.campaign,
		netRevenue: hasOrderData ? row.netRevenue : null,
		spend: hasSpendData ? row.spend : null,
		contribution: financialsAvailable ? row.contribution : null,
		costSource: row.costSource,
	}));
	const money = (amount: number | null) =>
		amount === null ? "Unknown" : formatMoney(amount, currency, locale);
	const date = new Intl.DateTimeFormat(locale, {
		dateStyle: "medium",
		timeZone: "UTC",
	});
	const firstDate = trend[0].date;
	const lastDate = trend[trend.length - 1].date;
	const indicator =
		coverage && coverage.totalOrders > 0
			? {
					label: "Attributed orders",
					count: coverage.totalOrders - coverage.unmatchedOrders,
					total: coverage.totalOrders,
					detail: `${coverage.unmatchedOrders.toLocaleString(locale)} of ${coverage.totalOrders.toLocaleString(locale)} unmatched`,
				}
			: hasOrderData
				? {
						label: "Campaign cost coverage",
						count: campaigns.filter((row) => row.costs !== null)
							.length,
						total: campaigns.length,
						detail: "Campaigns with costs on every reported day, including estimates",
					}
				: null;
	const efficiency = financialsAvailable ? summary.roas : null;
	const cards = [
		{
			label: "Net revenue",
			value: money(hasOrderData ? summary.netRevenue : null),
			detail: hasOrderData
				? `${money(summary.refunds)} in refunds`
				: "Waiting for synced order data",
			icon: ReceiptTextIcon,
			color: "bg-indigo-600",
		},
		{
			label: "Ad spend",
			value: money(hasSpendData ? summary.spend : null),
			detail: !hasSpendData
				? "Waiting for synced ad data"
				: summary.spend === null
					? "Spend is missing for some activity"
					: "Total recorded campaign spend",
			icon: CreditCardIcon,
			color: "bg-sky-600",
		},
		{
			label: connected ? "Marketing efficiency (MER)" : "Revenue / spend",
			value:
				efficiency === null
					? "N/A"
					: `${new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(efficiency)}×`,
			detail: connected
				? "Store net revenue per unit of ad spend"
				: "Net revenue per unit of imported spend",
			icon: ChartColumnIncreasingIcon,
			color: "bg-teal-600",
		},
		{
			label: "Contribution after ads",
			value: money(financialsAvailable ? summary.contribution : null),
			detail: hasOrderData ? (
				<CostSourceLabel source={costSource} />
			) : (
				"Order costs unavailable"
			),
			icon: WalletIcon,
			color: "bg-violet-600",
		},
	];

	return (
		<>
			<section
				aria-labelledby="dashboard-overview"
				className="flex flex-wrap items-center justify-between gap-5 rounded-2xl border bg-linear-to-br from-indigo-50/80 via-card to-card px-5 py-5 dark:from-indigo-950/40 sm:px-7"
			>
				<div className="min-w-0">
					<h2
						id="dashboard-overview"
						className="text-xl font-semibold tracking-tight"
					>
						Campaign overview
					</h2>
					<p className="mt-2 text-sm text-muted-foreground">
						{connected ? "Connected accounts" : "Saved import"} ·{" "}
						{currency}
					</p>
					<p className="mt-1 text-sm font-medium">
						<time dateTime={firstDate}>
							{date.format(new Date(firstDate))}
						</time>
						{lastDate !== firstDate && (
							<>
								{" "}
								–{" "}
								<time dateTime={lastDate}>
									{date.format(new Date(lastDate))}
								</time>
							</>
						)}
					</p>
					<Link
						href={reportPath}
						className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
					>
						Open campaign report{" "}
						<ArrowRightIcon className="size-4" aria-hidden="true" />
					</Link>
				</div>
				{indicator && (
					<div className="flex max-w-80 items-center gap-4">
						<div
							className="relative grid size-20 shrink-0 place-items-center rounded-full bg-indigo-50 dark:bg-indigo-950"
							style={{
								backgroundImage: `conic-gradient(var(--color-indigo-500) ${(indicator.count / indicator.total) * 100}%, transparent 0)`,
							}}
						>
							<div className="grid size-16 place-items-center rounded-full bg-card text-lg font-semibold tabular-nums">
								{new Intl.NumberFormat(locale, {
									style: "percent",
									maximumFractionDigits: 1,
								}).format(indicator.count / indicator.total)}
							</div>
						</div>
						<div>
							<p className="text-sm font-medium">
								{indicator.label}
							</p>
							<p className="mt-1 text-xs text-muted-foreground">
								{indicator.detail}
							</p>
						</div>
					</div>
				)}
			</section>
			<dl
				aria-label="Campaign metrics"
				className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"
			>
				{cards.map(({ label, value, detail, icon: Icon, color }) => (
					<div
						key={label}
						className="flex min-w-0 flex-col rounded-2xl border bg-card p-4 sm:p-5"
					>
						<dt className="flex flex-1 items-start gap-2.5 text-sm font-medium">
							<span
								className={`grid size-7 shrink-0 place-items-center rounded-lg ${color} text-white`}
							>
								<Icon className="size-4" aria-hidden="true" />
							</span>
							<span className="pt-1">{label}</span>
						</dt>
						<dd className="mt-5">
							<strong className="block text-2xl font-semibold tracking-tight tabular-nums [overflow-wrap:anywhere]">
								{value}
							</strong>
							<span className="mt-1.5 block text-xs text-muted-foreground">
								{detail}
							</span>
						</dd>
					</div>
				))}
			</dl>
			<div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
				<CampaignTrend
					key={`${currency}/${firstDate}/${lastDate}`}
					currency={currency}
					days={visibleTrend}
					locale={locale}
				/>
				<CampaignComparison
					key={`${currency}/${firstDate}/${lastDate}/${hasOrderData}`}
					summaries={comparison}
					currency={currency}
					locale={locale}
					initialRankBy={hasOrderData ? "netRevenue" : "spend"}
					campaignsPerPage={3}
				/>
			</div>
		</>
	);
}
