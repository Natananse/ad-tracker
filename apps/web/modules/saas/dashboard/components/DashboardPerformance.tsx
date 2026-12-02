import { CostSourceLabel } from "@saas/tracking/components/CostSourceLabel";
import { formatMoney } from "@saas/tracking/lib/campaign-report";
import { ActivityIcon } from "lucide-react";
import type { ReactNode } from "react";
import type { DashboardData } from "../lib/server";
import styles from "./Dashboard.module.scss";
import { DashboardCampaigns } from "./DashboardCampaigns";
import { DashboardTrend } from "./DashboardTrend";

type CurrencyMetrics = DashboardData["currencies"][number];

export function DashboardPerformance({
	metrics,
	hasOrderData,
	hasSpendData,
	source,
	locale,
	actions,
	emptyMessage,
}: Pick<DashboardData, "hasOrderData" | "hasSpendData"> & {
	source: DashboardData["source"] | "example";
	metrics?: CurrencyMetrics;
	actions?: ReactNode;
	emptyMessage?: string;
	locale: string;
}) {
	if (!metrics?.campaigns.length) {
		return (
			<section aria-labelledby="dashboard-empty" className={styles.empty}>
				<ActivityIcon aria-hidden="true" size={29} />
				<div>
					<h2 id="dashboard-empty">No activity to report.</h2>
					<p>{emptyMessage}</p>
					{actions}
				</div>
			</section>
		);
	}

	const { campaigns, coverage, costSource, currency, summary, trend } =
		metrics;
	const hasBothSources = hasOrderData && hasSpendData;
	const totals = {
		netRevenue: hasOrderData ? summary.netRevenue : null,
		spend: hasSpendData ? summary.spend : null,
		contribution: hasBothSources ? summary.contribution : null,
	};
	const visibleTrend = trend.map((day) => ({
		...day,
		netRevenue: hasOrderData ? day.netRevenue : null,
		spend: hasSpendData ? day.spend : null,
		contribution: hasBothSources ? day.contribution : null,
	}));
	const comparison = campaigns.map((campaign) => ({
		channel: campaign.channel,
		campaign: campaign.campaign,
		netRevenue: hasOrderData ? campaign.netRevenue : null,
		spend: hasSpendData ? campaign.spend : null,
		contribution: hasBothSources ? campaign.contribution : null,
		costSource: campaign.costSource,
	}));
	const money = (amount: number | null) =>
		amount === null ? "Unknown" : formatMoney(amount, currency, locale);
	const efficiency = hasBothSources ? summary.roas : null;
	const costedCampaigns = campaigns.filter(
		(row) => row.costs !== null,
	).length;
	const indicator =
		coverage && coverage.totalOrders > 0
			? {
					label: "Attributed orders",
					count: coverage.totalOrders - coverage.unmatchedOrders,
					total: coverage.totalOrders,
					description: `${coverage.unmatchedOrders.toLocaleString(locale)} of ${coverage.totalOrders.toLocaleString(locale)} orders unmatched`,
				}
			: hasOrderData
				? {
						label: "Campaign cost coverage",
						count: costedCampaigns,
						total: campaigns.length,
						description: `${costedCampaigns.toLocaleString(locale)} of ${campaigns.length.toLocaleString(locale)} campaigns with complete costs, including estimates`,
					}
				: null;

	return (
		<>
			<div className={styles.feature}>
				<DashboardTrend
					key={`${currency}/${trend[0]?.date}/${trend.at(-1)?.date}`}
					currency={currency}
					locale={locale}
					days={visibleTrend}
					totals={totals}
				/>
				<section
					className={styles.statement}
					aria-labelledby="statement-heading"
				>
					<header>
						<h2 id="statement-heading">Period totals</h2>
						<span>{currency}</span>
					</header>
					<dl className={styles.statementRows}>
						<div>
							<dt>Gross sales</dt>
							<dd>
								{money(hasOrderData ? summary.sales : null)}
							</dd>
						</div>
						<div>
							<dt>Refunds</dt>
							<dd>
								{money(hasOrderData ? summary.refunds : null)}
							</dd>
						</div>
						<div>
							<dt>Ad spend</dt>
							<dd>{money(totals.spend)}</dd>
						</div>
						<div>
							<dt>
								Order costs{" "}
								{hasOrderData && (
									<CostSourceLabel source={costSource} />
								)}
							</dt>
							<dd>
								{money(hasOrderData ? summary.costs : null)}
							</dd>
						</div>
						<div className={styles.contribution}>
							<dt>Contribution after ads</dt>
							<dd
								data-loss={
									totals.contribution !== null &&
									totals.contribution < 0
								}
							>
								{money(totals.contribution)}
							</dd>
						</div>
						<div className={styles.ratio}>
							<dt>
								{source === "connected"
									? "Marketing efficiency (MER)"
									: "Revenue / spend"}
							</dt>
							<dd>
								{efficiency === null
									? "N/A"
									: `${new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(efficiency)}×`}
							</dd>
						</div>
					</dl>
					{indicator && (
						<div className={styles.coverage}>
							<div>
								<span>{indicator.label}</span>
								<strong>
									{new Intl.NumberFormat(locale, {
										style: "percent",
										maximumFractionDigits: 1,
									}).format(
										indicator.count / indicator.total,
									)}
								</strong>
							</div>
							<meter
								min={0}
								value={indicator.count}
								max={indicator.total}
								aria-label={indicator.label}
							/>
							<small>{indicator.description}</small>
						</div>
					)}
				</section>
			</div>
			<DashboardCampaigns
				key={`${currency}/${trend[0]?.date}/${trend.at(-1)?.date}/${hasOrderData}`}
				summaries={comparison}
				locale={locale}
				currency={currency}
				initialRankBy={hasOrderData ? "netRevenue" : "spend"}
				campaignsPerPage={5}
			/>
		</>
	);
}
