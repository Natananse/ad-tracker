import {
	getAdapter,
	listProviders,
} from "@repo/api/modules/connections/registry";
import { providerSetup } from "@repo/api/modules/connections/setup";
import {
	connectionStatusLabel,
	providerName,
} from "@saas/tracking/lib/connection-labels";
import { PlugIcon } from "lucide-react";
import Link from "next/link";
import type { DashboardData } from "../lib/server";

export function DashboardAccounts({
	accounts,
	canEdit,
	reportPath,
	locale,
}: Pick<DashboardData, "accounts" | "canEdit"> & {
	reportPath: string;
	locale: string;
}) {
	const grouped = Map.groupBy(accounts, (account) => account.provider);
	const providers = new Set([...grouped.keys(), ...listProviders()]);
	const format = new Intl.DateTimeFormat(locale, {
		dateStyle: "medium",
		timeStyle: "short",
		timeZone: "UTC",
	});

	return (
		<section
			aria-labelledby="dashboard-accounts"
			className="rounded-2xl border bg-card p-5 sm:p-6"
		>
			<div className="flex flex-wrap items-center justify-between gap-3">
				<h2
					id="dashboard-accounts"
					className="flex items-center gap-2 text-lg font-semibold tracking-tight"
				>
					<PlugIcon
						aria-hidden="true"
						className="size-5 text-teal-700 dark:text-teal-300"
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
			<dl className="mt-3 divide-y text-sm">
				{Array.from(providers, (provider) => {
					const saved = grouped.get(provider);
					const adapter = getAdapter(provider);
					const setup = adapter && providerSetup(adapter);
					const setupMessage =
						setup && !setup.available ? setup.message : null;
					return (
						<div
							key={provider}
							className="grid gap-x-4 gap-y-1 py-2.5 last:pb-0 sm:grid-cols-[9rem_minmax(0,1fr)]"
						>
							<dt className="font-medium">
								{providerName(provider)}
							</dt>
							<dd className="min-w-0 space-y-1.5">
								{saved && (
									<ul className="space-y-2">
										{saved.map((account) => (
											<AccountRow
												key={account.id}
												account={account}
												format={format}
											/>
										))}
									</ul>
								)}
								{(setupMessage || !saved) && (
									<p className="text-muted-foreground">
										{setupMessage ??
											"No connected accounts"}
									</p>
								)}
							</dd>
						</div>
					);
				})}
			</dl>
		</section>
	);
}

function AccountRow({
	account,
	format,
}: {
	account: DashboardData["accounts"][number];
	format: Intl.DateTimeFormat;
}) {
	const { accountName, lastSyncedAt, status } = account;
	return (
		<li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
			<div className="min-w-0">
				<p className="[overflow-wrap:anywhere]">{accountName}</p>
				<p className="text-xs text-muted-foreground">
					{lastSyncedAt ? (
						<>
							Last synced{" "}
							<time dateTime={lastSyncedAt}>
								{format.format(new Date(lastSyncedAt))} UTC
							</time>
						</>
					) : (
						"Never synced"
					)}
				</p>
			</div>
			<span
				className={`rounded-full px-2.5 py-1 text-xs font-medium ${status === "active" ? "bg-teal-50 text-teal-800 dark:bg-teal-950 dark:text-teal-300" : "bg-muted text-foreground"}`}
			>
				{connectionStatusLabel(status)}
			</span>
		</li>
	);
}
