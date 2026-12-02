import {
	getAdapter,
	listProviders,
} from "@repo/api/modules/connections/registry";
import { providerSetup } from "@repo/api/modules/connections/setup";
import {
	connectionStatusLabel,
	providerName,
} from "@saas/tracking/lib/connection-labels";
import { ArrowUpRightIcon } from "lucide-react";
import Link from "next/link";
import type { DashboardData } from "../lib/server";
import styles from "./Dashboard.module.scss";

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
			className={styles.accounts}
		>
			<header>
				<h2 id="dashboard-accounts">Connected accounts</h2>
				<Link href={`${reportPath}#report-connections-title`}>
					{canEdit ? "Manage connections" : "View connections"}
					<ArrowUpRightIcon size={14} aria-hidden="true" />
				</Link>
			</header>
			<details open={accounts.length > 0}>
				<summary>
					{accounts.length.toLocaleString(locale)}{" "}
					{accounts.length === 1 ? "account" : "accounts"} connected ·
					View provider status
				</summary>
				<dl className={styles.providerList}>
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
			</details>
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
