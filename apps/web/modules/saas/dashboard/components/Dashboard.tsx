import { TrackingLinkForm } from "@saas/tracking/components/TrackingLinkForm";
import { parseCampaignCsv } from "@saas/tracking/lib/campaign-report";
import { Button } from "@ui/components/button";
import {
	ArrowUpRightIcon,
	Building2Icon,
	CalendarDaysIcon,
	FolderIcon,
	LogOutIcon,
} from "lucide-react";
import { Instrument_Serif } from "next/font/google";
import Form from "next/form";
import Link from "next/link";
import { getLocale } from "next-intl/server";
import { dashboardExampleCsv } from "../lib/example";
import {
	currencyMetrics,
	type DashboardPeriod,
	dashboardPeriod,
} from "../lib/metrics";
import { getDashboardData } from "../lib/server";
import styles from "./Dashboard.module.scss";
import { DashboardAccounts } from "./DashboardAccounts";
import { DashboardPerformance } from "./DashboardPerformance";

const headline = Instrument_Serif({
	weight: "400",
	style: ["normal", "italic"],
	subsets: ["latin"],
	variable: "--dashboard-headline",
	display: "swap",
});

const sourceLabels = {
	connected: "Connected accounts",
	import: "Saved import",
	example: "Example data",
};

const periods: Record<DashboardPeriod, string> = {
	all: "All time",
	"7d": "Last 7 days",
	"14d": "Last 14 days",
	"30d": "Last 30 days",
	"90d": "Last 90 days",
};

export async function Dashboard({
	organizationId,
	organizationSlug,
	organizationName,
	example: requestedExample = false,
	period: requestedPeriod,
	currency,
}: {
	organizationId?: string;
	organizationSlug?: string;
	organizationName?: string;
	example?: boolean;
	period?: string;
	currency?: string;
}) {
	const period = dashboardPeriod(requestedPeriod);
	const [data, locale] = await Promise.all([
		getDashboardData(organizationId, period),
		getLocale(),
	]);
	const emptyWorkspace = !data.accounts.length && !data.currencies.length;
	const example = emptyWorkspace && requestedExample;
	const selected = example
		? currencyMetrics(parseCampaignCsv(dashboardExampleCsv), "all")[0]
		: (data.currencies.find((item) => item.currency === currency) ??
			data.currencies.find((item) => item.campaigns.length > 0) ??
			data.currencies[0]);
	const path = organizationSlug
		? `/app/${encodeURIComponent(organizationSlug)}`
		: "/app";
	const reportPath = `${path}/reports/campaigns`;
	const hasActivity = Boolean(selected?.campaigns.length);
	let emptyMessage: string | undefined;
	if (!hasActivity) {
		if (selected) {
			emptyMessage = `No campaign activity in ${selected.currency} for this period.`;
		} else if (data.accounts.length) {
			emptyMessage = data.accounts.some(
				(account) => !account.lastSyncedAt,
			)
				? "A connected account has yet to complete its first sync."
				: "Your connected accounts have no campaign activity for the synced dates.";
		} else {
			emptyMessage = data.canEdit
				? "Connect a store or ad account, or import a campaign report to see your performance here."
				: "Your metrics will appear here when a workspace owner or admin adds campaign data.";
		}
	}
	const WorkspaceIcon = organizationId ? Building2Icon : FolderIcon;
	const firstDate = selected?.trend[0]?.date;
	const lastDate = selected?.trend.at(-1)?.date;
	const dates = new Intl.DateTimeFormat(locale, {
		dateStyle: "medium",
		timeZone: "UTC",
	});
	const source = example ? "example" : data.source;

	return (
		<div className={`${styles.dashboard} ${headline.variable}`}>
			<div className={styles.contextBar}>
				<div className={styles.workspace}>
					<WorkspaceIcon size={15} aria-hidden="true" />
					<span>{organizationName ?? "Personal workspace"}</span>
					<span className={styles.slash} aria-hidden="true">
						/
					</span>
					<span>Dashboard</span>
				</div>
				{(selected || data.accounts.length > 0) && (
					<div className={styles.sourceControls}>
						<span className={styles.source} data-example={example}>
							{sourceLabels[source]}
						</span>
						{example ? (
							<Link href={path}>
								Exit example{" "}
								<LogOutIcon aria-hidden="true" size={14} />
							</Link>
						) : (
							<Link href={reportPath}>
								Open report{" "}
								<ArrowUpRightIcon
									aria-hidden="true"
									size={15}
								/>
							</Link>
						)}
					</div>
				)}
			</div>
			<header className={styles.header}>
				<div>
					<h1>
						Campaign <em>overview</em>
					</h1>
					{firstDate && lastDate && selected && (
						<p className={styles.period}>
							<CalendarDaysIcon size={14} aria-hidden="true" />
							<span>
								{dates.formatRange(
									new Date(firstDate),
									new Date(lastDate),
								)}
							</span>
							<span className={styles.unit}>
								{selected.currency}
							</span>
							<span>
								{selected.trend.length.toLocaleString(locale)}{" "}
								reporting{" "}
								{selected.trend.length === 1 ? "day" : "days"}
							</span>
						</p>
					)}
				</div>
				{selected && !example && (
					<Form
						key={`${period}/${selected.currency}`}
						action={path}
						scroll={false}
						className={styles.filters}
						aria-label="Dashboard filters"
					>
						<label>
							<CalendarDaysIcon
								aria-hidden="true"
								className="size-4 text-muted-foreground"
							/>
							<span className="sr-only">Date range</span>
							<select name="period" defaultValue={period}>
								{Object.entries(periods).map(([key, label]) => (
									<option key={key} value={key}>
										{label}
									</option>
								))}
							</select>
						</label>
						<label>
							<span className="sr-only">Currency</span>
							<select
								name="currency"
								defaultValue={selected.currency}
							>
								{data.currencies.map((item) => (
									<option key={item.currency}>
										{item.currency}
									</option>
								))}
							</select>
						</label>
						<Button type="submit" variant="outline">
							Apply
						</Button>
					</Form>
				)}
			</header>
			<DashboardPerformance
				metrics={selected}
				hasOrderData={hasActivity && (example || data.hasOrderData)}
				hasSpendData={hasActivity && (example || data.hasSpendData)}
				source={example ? "example" : data.source}
				locale={locale}
				emptyMessage={emptyMessage}
				actions={
					!hasActivity ? (
						<div className={styles.actions}>
							{selected && (
								<Button asChild size="sm" variant="primary">
									<Link
										href={{
											pathname: path,
											query: {
												currency: selected.currency,
												period: "all",
											},
										}}
									>
										View all time
									</Link>
								</Button>
							)}
							<Button
								asChild
								size="sm"
								variant={selected ? "outline" : "primary"}
							>
								<Link
									href={`${reportPath}#report-connections-title`}
								>
									{data.canEdit && !data.accounts.length
										? "Connect accounts"
										: "View connections"}
								</Link>
							</Button>
							{data.canEdit && emptyWorkspace && (
								<Button asChild size="sm" variant="outline">
									<Link
										href={`${reportPath}#report-import-options`}
									>
										Import a report
									</Link>
								</Button>
							)}
							{emptyWorkspace && (
								<Button asChild size="sm" variant="link">
									<Link
										href={{
											pathname: path,
											query: { example: "1" },
										}}
									>
										View example dashboard
									</Link>
								</Button>
							)}
						</div>
					) : undefined
				}
			/>
			<DashboardAccounts
				accounts={data.accounts}
				canEdit={data.canEdit}
				reportPath={reportPath}
				locale={locale}
			/>
			{data.canEdit && (
				<div className={styles.trackingTool}>
					<TrackingLinkForm />
				</div>
			)}
		</div>
	);
}
