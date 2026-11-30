import { TrackingLinkForm } from "@saas/tracking/components/TrackingLinkForm";
import {
	parseCampaignCsv,
	SAMPLE_CSV,
} from "@saas/tracking/lib/campaign-report";
import { Button } from "@ui/components/button";
import { Building2Icon, CalendarDaysIcon, FolderIcon } from "lucide-react";
import Form from "next/form";
import Link from "next/link";
import { getLocale } from "next-intl/server";
import {
	currencyMetrics,
	type DashboardPeriod,
	dashboardPeriod,
} from "../lib/metrics";
import { getDashboardData } from "../lib/server";
import { DashboardAccounts } from "./DashboardAccounts";
import { DashboardPerformance } from "./DashboardPerformance";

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
		? currencyMetrics(parseCampaignCsv(SAMPLE_CSV), "all")[0]
		: (data.currencies.find((item) => item.currency === currency) ??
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
				? "Your metrics will appear here when a store, ad account, or saved report supplies data."
				: "Your metrics will appear here when a workspace owner or admin adds campaign data.";
		}
	}
	const WorkspaceIcon = organizationId ? Building2Icon : FolderIcon;

	return (
		<div className="min-w-0 space-y-6 sm:space-y-8">
			<header className="flex flex-wrap items-end justify-between gap-4">
				<div className="min-w-0">
					<p className="mb-2 flex items-center gap-2 text-sm text-muted-foreground">
						<WorkspaceIcon
							aria-hidden="true"
							className="size-4 shrink-0"
						/>
						<span className="break-words">
							{organizationName ?? "Personal workspace"}
						</span>
					</p>
					<h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
						Dashboard
					</h1>
				</div>
				{selected && !example && (
					<Form
						key={`${period}/${selected.currency}`}
						action={path}
						scroll={false}
						className="flex flex-wrap items-center gap-2"
						aria-label="Dashboard filters"
					>
						<label className="flex h-9 items-center gap-2 rounded-lg border bg-card px-3">
							<CalendarDaysIcon
								aria-hidden="true"
								className="size-4 text-muted-foreground"
							/>
							<span className="sr-only">Date range</span>
							<select
								name="period"
								defaultValue={period}
								className="bg-card text-sm"
							>
								{Object.entries(periods).map(([key, label]) => (
									<option key={key} value={key}>
										{label}
									</option>
								))}
							</select>
						</label>
						<label className="flex h-9 items-center rounded-lg border bg-card px-2.5">
							<span className="sr-only">Currency</span>
							<select
								name="currency"
								defaultValue={selected.currency}
								className="bg-card text-sm"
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
			{data.canEdit && <TrackingLinkForm />}
			<DashboardPerformance
				metrics={selected}
				hasOrderData={hasActivity && (example || data.hasOrderData)}
				hasSpendData={hasActivity && (example || data.hasSpendData)}
				source={example ? "example" : data.source}
				locale={locale}
				reportPath={reportPath}
				emptyMessage={emptyMessage}
				actions={
					example ? (
						<Button
							asChild
							className="mt-3"
							size="sm"
							variant="outline"
						>
							<Link href={path}>Exit example</Link>
						</Button>
					) : !hasActivity ? (
						<div className="mt-3 flex flex-wrap gap-2">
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
							{emptyWorkspace && (
								<Button asChild size="sm" variant="primary">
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
							<Button asChild size="sm" variant="outline">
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
		</div>
	);
}
