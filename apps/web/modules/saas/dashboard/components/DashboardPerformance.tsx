import { CampaignComparison } from "@saas/tracking/components/CampaignComparison";
import { CampaignTrend } from "@saas/tracking/components/CampaignTrend";
import { CostSourceLabel } from "@saas/tracking/components/CostSourceLabel";
import { formatMoney } from "@saas/tracking/lib/campaign-report";
import {
	ArrowRightIcon,
	CalendarDaysIcon,
	ChartColumnIncreasingIcon,
	ChartNoAxesCombinedIcon,
	CreditCardIcon,
	ReceiptTextIcon,
	WalletIcon,
} from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import type { DashboardData } from "../lib/server";
import styles from "./Dashboard.module.scss";

type CurrencyMetrics = DashboardData["currencies"][number];

const sourceLabels = {
	connected: "Connected accounts",
	import: "Saved import",
	example: "Example data",
};

export function DashboardPerformance({
	metrics,
	hasOrderData,
	hasSpendData,
	source,
	locale,
	reportPath,
	actions,
	emptyMessage,
}: Pick<DashboardData, "hasOrderData" | "hasSpendData"> & {
	source: keyof typeof sourceLabels;
	metrics?: CurrencyMetrics;
	actions?: ReactNode;
	emptyMessage?: string;
	locale: string;
	reportPath: string;
}) {
	if (!metrics?.campaigns.length) {
		return (
			<section aria-labelledby="dashboard-overview" className={styles.empty}>
				<span className={styles.emptyIcon}>
					<ChartNoAxesCombinedIcon size={24} aria-hidden="true" />
				</span>
				<div>
					<h2 id="dashboard-overview">Campaign overview</h2>
					<p>{emptyMessage ?? "No campaign activity to report yet."}</p>
					{actions}
				</div>
			</section>
		);
	}
	const { campaigns, costSource, coverage, currency, summary, trend } = metrics;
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
	const firstDate = trend[0]?.date;
	const lastDate = trend.at(-1)?.date;
	const indicator =
		coverage && coverage.totalOrders > 0
			? {
					label: "Attributed orders",
					count: coverage.totalOrders - coverage.unmatchedOrders,
					total: coverage.totalOrders,
					detail: `${coverage.unmatchedOrders.toLocaleString(locale)} of ${coverage.totalOrders.toLocaleString(locale)} unmatched`,
				}
			: hasOrderData && campaigns.length > 0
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
			color: styles.revenue,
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
			color: styles.spend,
		},
		{
			label: connected ? "Marketing efficiency (MER)" : "Revenue / spend",
			value:
				efficiency == null
					? "N/A"
					: `${new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(efficiency)}×`,
			detail: connected
				? "Store net revenue per unit of ad spend"
				: source === "example"
					? "Net revenue per unit of example spend"
					: "Net revenue per unit of imported spend",
			icon: ChartColumnIncreasingIcon,
			color: styles.efficiency,
		},
		{
			label: "Contribution after ads",
			value: money(financialsAvailable ? summary.contribution : null),
			detail:
				hasOrderData && costSource ? (
					<CostSourceLabel source={costSource} />
				) : (
					"Order costs unavailable"
				),
			icon: WalletIcon,
			color: styles.contribution,
		},
	];

	return (
		<>
			<section aria-labelledby="dashboard-overview" className={styles.overview}>
				<header className={styles.overviewHeader}>
					<div>
						<p className={styles.source}>{sourceLabels[source]} · {currency}</p>
						<h2 id="dashboard-overview">Campaign overview</h2>
						{firstDate && lastDate && (
							<p className={styles.dates}>
								<CalendarDaysIcon size={15} aria-hidden="true" />
								<span>
									<time dateTime={firstDate}>{date.format(new Date(firstDate))}</time>
									{lastDate !== firstDate && (
										<> – <time dateTime={lastDate}>{date.format(new Date(lastDate))}</time></>
									)}
								</span>
								<span>· {trend.length.toLocaleString(locale)} reporting {trend.length === 1 ? "day" : "days"}</span>
							</p>
						)}
					</div>
					{indicator && (
						<div className={styles.coverage}>
							<p>
								<strong>{new Intl.NumberFormat(locale, {
									style: "percent",
									maximumFractionDigits: 1,
								}).format(indicator.count / indicator.total)}</strong>
								{indicator.label}
							</p>
							<meter
								aria-label={indicator.label}
								min={0}
								max={indicator.total}
								value={indicator.count}
							/>
							<small>{indicator.detail}</small>
						</div>
					)}
				</header>
				<dl aria-label="Campaign metrics" className={styles.metrics}>
					{cards.map(({ label, value, detail, icon: Icon, color }) => (
						<div className={styles.metric} key={label}>
							<dt>
								<span className={color}><Icon size={16} aria-hidden="true" /></span>
								{label}
							</dt>
							<dd>
								<strong>{value}</strong>
								<span>{detail}</span>
							</dd>
						</div>
					))}
				</dl>
				<footer className={styles.reportFooter}>
					{actions ?? (
						<Link href={reportPath} className={styles.reportLink}>
							Open campaign report <ArrowRightIcon size={15} aria-hidden="true" />
						</Link>
					)}
				</footer>
			</section>
			<div className={styles.charts}>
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
