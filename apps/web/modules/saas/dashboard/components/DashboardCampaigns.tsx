"use client";

import type { CampaignComparison } from "@saas/tracking/components/CampaignComparison";
import { CostSourceLabel } from "@saas/tracking/components/CostSourceLabel";
import {
	type ChartMetric,
	chartMetrics,
} from "@saas/tracking/components/campaign-chart-metrics";
import { formatMoney } from "@saas/tracking/lib/format-money";
import {
	ArrowDownIcon,
	ChevronDownIcon,
	ChevronLeftIcon,
	ChevronRightIcon,
	SearchIcon,
	XIcon,
} from "lucide-react";
import { type ComponentProps, useId, useMemo, useRef, useState } from "react";
import styles from "./DashboardCampaigns.module.scss";

export function DashboardCampaigns({
	summaries,
	currency,
	locale,
	campaignsPerPage = 6,
	initialRankBy = "netRevenue",
}: ComponentProps<typeof CampaignComparison>) {
	const titleId = useId();
	const [preferredMetric, setPreferredMetric] =
		useState<ChartMetric>(initialRankBy);
	const [page, setPage] = useState(0);
	const [query, setQuery] = useState("");
	const searchInput = useRef<HTMLInputElement>(null);
	const availableMetrics = useMemo(
		() =>
			chartMetrics.filter(({ key }) =>
				summaries.some((row) => row[key] !== null),
			),
		[summaries],
	);
	const rankBy = availableMetrics.some(({ key }) => key === preferredMetric)
		? preferredMetric
		: availableMetrics[0]?.key;
	const ranked = useMemo(() => {
		const byName = new Intl.Collator(locale);
		const sorted = [...summaries].sort((a, b) => {
			if (rankBy) {
				const first = a[rankBy] ?? Number.NEGATIVE_INFINITY;
				const second = b[rankBy] ?? Number.NEGATIVE_INFINITY;
				if (first !== second) {
					return second - first;
				}
			}
			return (
				byName.compare(a.campaign, b.campaign) ||
				byName.compare(a.channel, b.channel)
			);
		});
		return sorted.map((row, index) => ({ row, rank: index + 1 }));
	}, [summaries, locale, rankBy]);

	const term = query.trim().toLocaleLowerCase(locale);
	const matches = useMemo(
		() =>
			term
				? ranked.filter(
						({ row }) =>
							row.campaign
								.toLocaleLowerCase(locale)
								.includes(term) ||
							row.channel
								.toLocaleLowerCase(locale)
								.includes(term),
					)
				: ranked,
		[ranked, locale, term],
	);
	if (!ranked.length) {
		return null;
	}

	const biggest = rankBy ? Math.max(0, ranked[0].row[rankBy] ?? 0) : 0;
	const smallest = rankBy
		? Math.min(
				0,
				ranked.findLast(({ row }) => row[rankBy] !== null)?.row[
					rankBy
				] ?? 0,
			)
		: 0;
	const range = biggest - smallest;
	const pageSize = Math.min(
		ranked.length,
		Math.max(1, Math.floor(campaignsPerPage) || 1),
	);
	const lastPage = Math.max(0, Math.ceil(matches.length / pageSize) - 1);
	const currentPage = Math.min(page, lastPage);
	const start = currentPage * pageSize;
	const rows = matches.slice(start, start + pageSize);

	return (
		<section aria-labelledby={titleId} className={styles.ledger}>
			<header className={styles.header}>
				<div className={styles.heading}>
					<h2 id={titleId}>
						{rankBy ? "Campaign rankings" : "Campaign totals"}
					</h2>
					<p role="status">
						{term && `${matches.length.toLocaleString(locale)} of `}
						{ranked.length.toLocaleString(locale)}{" "}
						{ranked.length === 1 ? "campaign" : "campaigns"} ·{" "}
						{currency}
					</p>
				</div>
				<div className={styles.controls}>
					<div className={styles.search}>
						<SearchIcon size={15} aria-hidden="true" />
						<input
							ref={searchInput}
							type="search"
							aria-label="Search campaigns"
							placeholder="Search by name or channel"
							value={query}
							onChange={(event) => {
								setQuery(event.target.value);
								setPage(0);
							}}
						/>
						{query && (
							<button
								type="button"
								aria-label="Clear search"
								onClick={() => {
									setQuery("");
									setPage(0);
									searchInput.current?.focus();
								}}
							>
								<XIcon size={15} aria-hidden="true" />
							</button>
						)}
					</div>
					{rankBy && (
						<label className={styles.sort}>
							<span>Rank by</span>
							<span className={styles.select}>
								<select
									value={rankBy}
									onChange={(event) => {
										setPreferredMetric(
											event.target.value as ChartMetric,
										);
										setPage(0);
									}}
								>
									{availableMetrics.map(({ key, label }) => (
										<option key={key} value={key}>
											{label}
										</option>
									))}
								</select>
								<ChevronDownIcon size={13} aria-hidden="true" />
							</span>
						</label>
					)}
				</div>
			</header>
			<table
				className={styles.table}
				aria-label={`${rankBy ? "Ranked campaign totals" : "Campaign totals"} in ${currency}`}
			>
				<thead>
					<tr>
						<th scope="col" className={styles.rankHeading}>
							<span className="sr-only">Rank</span>
							<span aria-hidden="true">#</span>
						</th>
						<th
							scope="col"
							className={styles.nameHeading}
							aria-sort={rankBy ? undefined : "ascending"}
						>
							Campaign
						</th>
						{chartMetrics.map(({ key, label }) => (
							<th
								key={key}
								scope="col"
								aria-sort={
									key === rankBy ? "descending" : undefined
								}
							>
								{key === rankBy && (
									<ArrowDownIcon
										size={12}
										aria-hidden="true"
									/>
								)}
								{label}
							</th>
						))}
					</tr>
				</thead>
				<tbody>
					{!rows.length && (
						<tr>
							<td
								colSpan={chartMetrics.length + 2}
								className={styles.empty}
							>
								No campaigns match your search.
							</td>
						</tr>
					)}
					{rows.map(({ row, rank }) => (
						<tr key={JSON.stringify([row.channel, row.campaign])}>
							<td className={styles.rank}>
								{rankBy && row[rankBy] !== null ? (
									rank.toLocaleString(locale, {
										minimumIntegerDigits: 2,
									})
								) : (
									<>
										<span className="sr-only">
											Unranked
										</span>
										<span aria-hidden="true">—</span>
									</>
								)}
							</td>
							<th scope="row" className={styles.campaign}>
								<strong>{row.campaign}</strong>
								<span>{row.channel}</span>
							</th>
							{chartMetrics.map(({ key, label }) => {
								const value = row[key];
								return (
									<td
										key={key}
										className={styles.amount}
										data-loss={
											value !== null && value < 0
												? ""
												: undefined
										}
									>
										<span
											className={styles.mobileLabel}
											aria-hidden="true"
										>
											{label}
										</span>
										{value === null ? (
											<span className={styles.unknown}>
												Unknown
											</span>
										) : (
											formatMoney(value, currency, locale)
										)}
										{key === rankBy &&
											value !== null &&
											range > 0 && (
												<span
													className={styles.scale}
													aria-hidden="true"
												>
													<i
														style={{
															insetInlineStart: `${(100 * (Math.min(value, 0) - smallest)) / range}%`,
															width: `${(100 * Math.abs(value)) / range}%`,
														}}
													/>
													{smallest < 0 &&
														biggest > 0 && (
															<b
																style={{
																	insetInlineStart: `${(100 * -smallest) / range}%`,
																}}
															/>
														)}
												</span>
											)}
										{key === "contribution" &&
											value !== null && (
												<span
													className={
														styles.costSource
													}
												>
													<CostSourceLabel
														source={row.costSource}
													/>
												</span>
											)}
									</td>
								);
							})}
						</tr>
					))}
				</tbody>
			</table>
			{lastPage > 0 && (
				<footer className={styles.footer}>
					<span role="status">
						{(start + 1).toLocaleString(locale)}–
						{(start + rows.length).toLocaleString(locale)} of{" "}
						{matches.length.toLocaleString(locale)}
					</span>
					<div>
						<button
							type="button"
							aria-label="Previous campaigns"
							disabled={currentPage === 0}
							onClick={() => setPage(currentPage - 1)}
						>
							<ChevronLeftIcon size={15} aria-hidden="true" />
						</button>
						<button
							type="button"
							aria-label="Next campaigns"
							disabled={currentPage === lastPage}
							onClick={() => setPage(currentPage + 1)}
						>
							<ChevronRightIcon size={15} aria-hidden="true" />
						</button>
					</div>
				</footer>
			)}
		</section>
	);
}
