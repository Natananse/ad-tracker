import {
	connectionStatusLabel,
	providerName,
} from "@saas/tracking/lib/connection-labels";
import { Button } from "@ui/components/button";
import {
	ArrowRightIcon,
	Building2Icon,
	CalendarDaysIcon,
	ChartNoAxesCombinedIcon,
	FolderIcon,
	PlugIcon,
} from "lucide-react";
import Form from "next/form";
import Link from "next/link";
import { getLocale } from "next-intl/server";
import { type DashboardPeriod, dashboardPeriod } from "../lib/metrics";
import { type DashboardData, getDashboardData } from "../lib/server";
import { DashboardPerformance } from "./DashboardPerformance";

const periods: Record<DashboardPeriod, string> = {
	all: "All time",
	"7d": "Last 7 days",
	"14d": "Last 14 days",
	"30d": "Last 30 days",
	"90d": "Last 90 days",
};

function AccountStatus({
	accounts,
	reportPath,
	locale,
	canEdit,
}: Pick<DashboardData, "accounts" | "canEdit"> & {
	reportPath: string;
	locale: string;
}) {
	const format = new Intl.DateTimeFormat(locale, {
		dateStyle: "medium",
		timeStyle: "short",
		timeZone: "UTC",
	});
	return (
		<section
			className="rounded-2xl border bg-card p-5 sm:p-6"
			aria-labelledby="dashboard-accounts"
		>
			<div className="flex flex-wrap items-center justify-between gap-3">
				<h2
					id="dashboard-accounts"
					className="flex items-center gap-2 text-lg font-semibold tracking-tight"
				>
					<PlugIcon
						className="size-5 text-teal-700 dark:text-teal-300"
						aria-hidden="true"
					/>
					Connected accounts
				</h2>
				<Link
					href={`${reportPath}#report-connections-title`}
					className="text-sm font-medium text-primary hover:underline"
				>
					{canEdit ? "Manage connections" : "View connections"}
				</Link>
			</div>
			{accounts.length ? (
				<ul className="mt-3 divide-y">
					{accounts.map((account) => (
						<li
							key={account.id}
							className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2 py-3 last:pb-0"
						>
							<div className="min-w-0">
								<p className="break-words font-medium">
									{account.accountName}
								</p>
								<p className="text-xs text-muted-foreground">
									{providerName(account.provider)}
								</p>
							</div>
							<div className="flex flex-wrap items-center gap-x-4 gap-y-1">
								{account.lastSyncedAt && (
									<p className="text-xs text-muted-foreground">
										Last synced{" "}
										<time dateTime={account.lastSyncedAt}>
											{format.format(
												new Date(account.lastSyncedAt),
											)}{" "}
											UTC
										</time>
									</p>
								)}
								<span
									className={`rounded-full px-2.5 py-1 text-xs font-medium ${account.status === "active" ? "bg-teal-50 text-teal-800 dark:bg-teal-950 dark:text-teal-300" : "bg-muted text-foreground"}`}
								>
									{connectionStatusLabel(account.status)}
								</span>
							</div>
						</li>
					))}
				</ul>
			) : (
				<p className="mt-2 text-sm text-muted-foreground">
					This workspace is using a saved import.
				</p>
			)}
		</section>
	);
}

export async function Dashboard({
	organizationId,
	organizationSlug,
	organizationName,
	period: requestedPeriod,
	currency,
}: {
	organizationId?: string;
	organizationSlug?: string;
	organizationName?: string;
	period?: string;
	currency?: string;
}) {
	const period = dashboardPeriod(requestedPeriod);
	const [data, locale] = await Promise.all([
		getDashboardData(organizationId, period),
		getLocale(),
	]);
	const selected =
		data.currencies.find((item) => item.currency === currency) ??
		data.currencies[0];
	const path = organizationSlug
		? `/app/${encodeURIComponent(organizationSlug)}`
		: "/app";
	const reportPath = `${path}/reports/campaigns`;
	const connected = data.source === "connected";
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
				{selected && (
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
			{selected?.campaigns.length ? (
				<DashboardPerformance
					metrics={selected}
					hasOrderData={data.hasOrderData}
					hasSpendData={data.hasSpendData}
					source={data.source}
					locale={locale}
					reportPath={reportPath}
				/>
			) : (
				<section className="rounded-2xl border bg-linear-to-br from-indigo-50 via-card to-card p-6 dark:from-indigo-950/40 sm:p-8">
					<ChartNoAxesCombinedIcon
						aria-hidden="true"
						className="mb-5 size-8 text-indigo-600 dark:text-indigo-300"
					/>
					<h2 className="text-2xl font-semibold tracking-tight">
						{selected
							? "No activity in this period"
							: connected
								? "No synced campaign activity yet"
								: "Add your first campaign report"}
					</h2>
					<p className="mt-2 max-w-xl text-sm leading-relaxed text-muted-foreground">
						{selected
							? `Choose a longer date range to see campaign activity in ${selected.currency}.`
							: connected
								? "Check the sync status of your accounts in Connections. Your totals will appear here once campaign data is available."
								: data.canEdit
									? "Connect Shopify for sales and refunds. Add an ad account for campaign spend. You can also start with a saved CSV or JSON import."
									: "An owner or admin can connect accounts or save a report for this workspace."}
					</p>
					<div className="mt-5 flex flex-wrap gap-2">
						{selected ? (
							<Button asChild variant="primary">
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
						) : (
							<Button asChild variant="primary">
								<Link
									href={`${reportPath}#report-connections-title`}
								>
									{connected || !data.canEdit
										? "View connections"
										: "Connect accounts"}
								</Link>
							</Button>
						)}
						{!selected && !connected && data.canEdit ? (
							<Button asChild variant="outline">
								<Link
									href={`${reportPath}#report-import-options`}
								>
									Import a report
								</Link>
							</Button>
						) : (
							<Button asChild variant="outline">
								<Link href={reportPath}>
									Open campaign report{" "}
									<ArrowRightIcon
										className="ml-1.5 size-4"
										aria-hidden="true"
									/>
								</Link>
							</Button>
						)}
					</div>
				</section>
			)}
			{(selected || connected) && (
				<AccountStatus
					accounts={data.accounts}
					canEdit={data.canEdit}
					reportPath={reportPath}
					locale={locale}
				/>
			)}
		</div>
	);
}
