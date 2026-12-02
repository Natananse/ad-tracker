"use client";

import { CostSourceLabel } from "@saas/tracking/components/CostSourceLabel";
import type { CampaignTrendDay } from "@saas/tracking/lib/campaign-report";
import {
	currencyFormat,
	decimalAmount,
	formatMoney,
} from "@saas/tracking/lib/format-money";
import {
	ChevronDownIcon,
	ChevronLeftIcon,
	ChevronRightIcon,
} from "lucide-react";
import { useId, useMemo, useState } from "react";
import styles from "./DashboardTrend.module.scss";

const series = [
	{ key: "netRevenue", label: "Net revenue", control: "Revenue" },
	{ key: "spend", label: "Ad spend", control: "Spend" },
	{
		key: "contribution",
		label: "Contribution after ads",
		control: "After ads",
	},
] as const;
type Metric = (typeof series)[number]["key"];
type TrendDay = Omit<CampaignTrendDay, "netRevenue"> & {
	netRevenue: number | null;
};
const daysPerPage = 14;

export function DashboardTrend({
	days,
	currency,
	locale,
	totals,
}: {
	days: TrendDay[];
	currency: string;
	locale: string;
	totals: Record<Metric, number | null>;
}) {
	const id = useId();
	const [choice, setChoice] = useState<Metric>("netRevenue");
	const [pagesBack, setPagesBack] = useState(0);
	const [inspection, setInspection] = useState<string | null>(null);
	const available = useMemo(
		() => series.filter(({ key }) => days.some((day) => day[key] !== null)),
		[days],
	);
	if (!days.length) {
		return null;
	}
	const selected =
		available.find(({ key }) => key === choice) ?? available[0];
	if (!selected) {
		return (
			<section className={styles.hero} aria-labelledby={id}>
				<div className={styles.heading}>
					<h2 id={id}>Daily performance</h2>
				</div>
				<p className={styles.noValues}>
					No daily amounts are available for this period.
				</p>
			</section>
		);
	}
	const { key: metric, label } = selected;

	const lastPage = Math.ceil(days.length / daysPerPage) - 1;
	const page = lastPage - Math.min(lastPage, pagesBack);
	const end = days.length - (lastPage - page) * daysPerPage;
	const window = days.slice(Math.max(0, end - daysPerPage), end);
	const inspected = window.find((day) => day.date === inspection);
	const values = window.flatMap((day) =>
		day[metric] === null ? [] : [day[metric]],
	);
	const minimum = Math.min(0, ...values);
	const maximum = Math.max(0, ...values);
	const span = maximum - minimum;
	const height = (amount: number) =>
		span ? ((amount - minimum) / span) * 100 : 0;
	const ticks = [maximum, minimum];
	if (maximum > 0 && minimum < 0) {
		ticks.push(0);
	} else {
		ticks.push(Math.round((minimum + maximum) / 2));
	}
	const axes = [...new Set(ticks)].filter(
		(tick) => tick === 0 || Math.abs(tick) > span * 0.1,
	);
	const money = (value: number | null) =>
		value === null ? "Unknown" : formatMoney(value, currency, locale);
	const date = new Intl.DateTimeFormat(locale, {
		month: "short",
		day: "numeric",
		year: "numeric",
		timeZone: "UTC",
	});
	const shortDate = new Intl.DateTimeFormat(locale, {
		month: "short",
		day: "numeric",
		timeZone: "UTC",
		...(window[0].date.slice(0, 4) !== window.at(-1)?.date.slice(0, 4) && {
			year: "numeric",
		}),
	});
	const { formatter, places } = currencyFormat(currency, locale);
	const axisFormat = new Intl.NumberFormat(locale, {
		style: "currency",
		currency,
		notation: "compact",
		maximumFractionDigits: Math.max(places, 1),
	});
	const value = totals[metric];
	const estimated =
		metric === "contribution" &&
		days.some(
			(day) =>
				day.contribution !== null &&
				(day.costSource === "estimated" || day.costSource === "mixed"),
		);
	const hasGaps = window.some(
		(day, i) =>
			i > 0 &&
			Date.parse(day.date) - Date.parse(window[i - 1].date) > 86_400_000,
	);
	const hasMissing = window.some((day) => day[metric] === null);

	return (
		<section className={styles.hero} aria-labelledby={id}>
			<div className={styles.heading}>
				<h2 id={id}>{label}</h2>
				<fieldset className={styles.switches} aria-label="Chart metric">
					{series.map(({ key, label: name, control }) => (
						<button
							key={key}
							type="button"
							aria-label={name}
							aria-pressed={metric === key}
							disabled={
								!available.some((item) => item.key === key)
							}
							onClick={() => setChoice(key)}
						>
							{control}
						</button>
					))}
				</fieldset>
			</div>
			<p
				className={styles.total}
				data-long={
					(value !== null && money(value).length > 12) || undefined
				}
			>
				{value === null
					? "Unknown"
					: formatter
							.formatToParts(decimalAmount(value, places))
							.map((part, i) => (
								<span
									key={i}
									className={
										part.type === "decimal" ||
										part.type === "fraction"
											? styles.fraction
											: undefined
									}
								>
									{part.value}
								</span>
							))}
			</p>
			<div className={styles.chartHeader}>
				<span>Daily totals · {currency}</span>
				{lastPage > 0 && (
					<div className={styles.paging}>
						<button
							type="button"
							disabled={page === 0}
							aria-label="Previous reporting days"
							onClick={() => {
								setPagesBack(lastPage - page + 1);
								setInspection(null);
							}}
						>
							<ChevronLeftIcon size={16} aria-hidden="true" />
						</button>
						<span aria-live="polite">
							{page + 1} / {lastPage + 1}
						</span>
						<button
							type="button"
							disabled={page === lastPage}
							aria-label="Next reporting days"
							onClick={() => {
								setPagesBack(lastPage - page - 1);
								setInspection(null);
							}}
						>
							<ChevronRightIcon size={16} aria-hidden="true" />
						</button>
					</div>
				)}
			</div>
			{values.length ? (
				<div className={styles.graph}>
					<div className={styles.axis} aria-hidden="true">
						{axes.map((tick) => (
							<span
								key={tick}
								style={{ bottom: `${height(tick)}%` }}
							>
								{axisFormat.format(decimalAmount(tick, places))}
							</span>
						))}
					</div>
					<fieldset
						className={styles.plot}
						data-sparse={window.length <= 4 || undefined}
						aria-label={`Daily ${label.toLowerCase()} in ${currency}`}
					>
						{axes.map((tick) => (
							<span
								aria-hidden="true"
								key={tick}
								className={styles.rule}
								data-zero={tick === 0 || undefined}
								style={{ bottom: `${height(tick)}%` }}
							/>
						))}
						{window.map((day, i) => {
							const amount = day[metric];
							const dayLabel = date.format(new Date(day.date));
							const showDate =
								window.length <= 4 ||
								i === 0 ||
								i === window.length - 1 ||
								(window.length >= 7 &&
									i === Math.floor(window.length / 2));
							return (
								<button
									key={day.date}
									type="button"
									className={styles.column}
									aria-label={`${dayLabel}, ${label}, ${money(amount)}`}
									onFocus={() => setInspection(day.date)}
									onBlur={() => setInspection(null)}
									onMouseEnter={() => setInspection(day.date)}
									onMouseLeave={() => setInspection(null)}
									onClick={() => setInspection(day.date)}
									data-active={
										inspected?.date === day.date ||
										undefined
									}
								>
									{amount !== null && (
										<span
											aria-hidden="true"
											className={styles.bar}
											data-negative={
												amount < 0 || undefined
											}
											style={{
												bottom: `${height(Math.min(amount, 0))}%`,
												height: `${span ? (Math.abs(amount) / span) * 100 : 0}%`,
											}}
										>
											{window.length <= 3 &&
												span > 0 &&
												Math.abs(amount) / span >
													0.28 && (
													<span
														className={
															styles.barLabel
														}
													>
														{axisFormat.format(
															decimalAmount(
																amount,
																places,
															),
														)}
													</span>
												)}
										</span>
									)}
									{amount === null && (
										<span
											aria-hidden="true"
											className={styles.missing}
											style={{ bottom: `${height(0)}%` }}
										>
											?
										</span>
									)}
									{showDate && (
										<span
											aria-hidden="true"
											className={styles.dayLabel}
										>
											{shortDate.format(
												new Date(day.date),
											)}
										</span>
									)}
								</button>
							);
						})}
					</fieldset>
				</div>
			) : (
				<p className={styles.noValues}>
					No daily amounts available for this metric.
				</p>
			)}
			{(estimated || hasGaps || (hasMissing && values.length > 0)) && (
				<p className={styles.note}>
					{[
						estimated && "Includes estimated costs.",
						hasGaps && "Only reported days are shown.",
						hasMissing &&
							values.length > 0 &&
							"A question mark indicates missing data.",
					]
						.filter(Boolean)
						.join(" ")}
				</p>
			)}
			<div className={styles.footer}>
				<details>
					<summary>
						Daily values{" "}
						<ChevronDownIcon size={14} aria-hidden="true" />
					</summary>
					<div className={styles.tableScroll}>
						<table>
							<caption className="sr-only">
								Daily campaign totals in {currency}
							</caption>
							<thead>
								<tr>
									<th scope="col">Date (UTC)</th>
									{series.map(({ key, label: name }) => (
										<th scope="col" key={key}>
											{name}
										</th>
									))}
								</tr>
							</thead>
							<tbody>
								{window.map((day) => (
									<tr key={day.date}>
										<th scope="row">
											<time dateTime={day.date}>
												{date.format(
													new Date(day.date),
												)}
											</time>
										</th>
										{series.map(({ key }) => (
											<td key={key}>
												{money(day[key])}
												{key === "contribution" &&
													day.contribution !==
														null && (
														<CostSourceLabel
															source={
																day.costSource
															}
														/>
													)}
											</td>
										))}
									</tr>
								))}
							</tbody>
						</table>
					</div>
				</details>
				{inspected && (
					<output className={styles.inspection}>
						{date.format(new Date(inspected.date))} ·{" "}
						{money(inspected[metric])}
					</output>
				)}
			</div>
		</section>
	);
}
