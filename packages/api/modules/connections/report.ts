import type { SourceFact } from "./types.ts";

export type DailySource = Omit<SourceFact, "key"> & {
	kind: "ads" | "orders";
	clickLabel?: string;
};
type ReportRow = Pick<
	SourceFact,
	| "date"
	| "currency"
	| "channel"
	| "campaign"
	| "sales"
	| "refunds"
	| "spend"
	| "costs"
	| "orders"
> & {
	platformCampaignId?: string;
	adClicks?: { label: string; count: number };
};

const norm = (value: string) => value.trim().toLowerCase();
const key = (...parts: string[]) => JSON.stringify(parts.map(norm));

/** Join actual ad campaign IDs to order UTMs. Aggregate ad clicks are never individual click evidence. */
export function connectedReport(
	days: DailySource[],
	hasOrderData = days.some((day) => day.kind === "orders"),
): ReportRow[] {
	const campaigns = new Map<
		string,
		{ name: string; id: string; date: string }
	>();
	const aliases = new Map<string, Set<string>>();
	const adChannels = new Set<string>();
	for (const day of days) {
		if (day.kind !== "ads" || !day.campaignId) {
			continue;
		}
		adChannels.add(norm(day.channel));
		const id = key(day.channel, day.campaignId);
		const alias = key(day.channel, day.campaign);
		const ids = aliases.get(alias) ?? new Set<string>();
		ids.add(id);
		aliases.set(alias, ids);
		const existing = campaigns.get(id);
		if (!existing || existing.date < day.date) {
			campaigns.set(id, {
				name: day.campaign,
				id: day.campaignId,
				date: day.date,
			});
		}
	}
	const rows = new Map<string, ReportRow>();
	const unknownSpend = new Set<string>();
	for (const day of days) {
		let { channel, campaign } = day;
		const idMatch = campaigns.get(key(channel, day.campaignId ?? campaign));
		const nameMatches = aliases.get(key(channel, campaign));
		const match =
			idMatch ??
			(!day.campaignId && nameMatches?.size === 1
				? campaigns.get([...nameMatches][0])
				: undefined);
		if (match) {
			const ambiguous =
				(aliases.get(key(channel, match.name))?.size ?? 0) > 1;
			campaign = ambiguous
				? `${match.name.slice(0, Math.max(1, 196 - match.id.length))} [${match.id}]`
				: match.name;
		} else if (day.kind === "orders" && adChannels.has(norm(channel))) {
			channel = campaign = "Unattributed";
		}
		const group = JSON.stringify([
			day.date,
			day.currency,
			channel,
			campaign,
		]);
		const row: ReportRow = rows.get(group) ?? {
			date: day.date,
			currency: day.currency,
			channel,
			campaign,
			sales: 0,
			refunds: 0,
			costs: hasOrderData ? 0 : null,
			spend: null,
			orders: 0,
		};
		row.sales += day.sales;
		row.refunds += day.refunds;
		row.orders += day.orders;
		if (day.kind === "orders") {
			row.costs =
				row.costs === null || day.costs === null
					? null
					: row.costs + day.costs;
		}
		if (match) {
			row.platformCampaignId = match.id;
		}
		if (day.kind === "ads") {
			const count = (row.adClicks?.count ?? 0) + day.clicks;
			if (!Number.isSafeInteger(count)) {
				throw new RangeError("Ad clicks exceed the reporting range.");
			}
			row.adClicks = {
				label: day.clickLabel ?? "Platform-reported ad clicks",
				count,
			};
			if (day.spend === null) {
				unknownSpend.add(group);
			}
			row.spend = unknownSpend.has(group)
				? null
				: (row.spend ?? 0) + (day.spend ?? 0);
		}
		if (
			![
				row.sales,
				row.refunds,
				row.orders,
				row.costs ?? 0,
				row.spend ?? 0,
			].every(Number.isSafeInteger)
		) {
			throw new RangeError(
				"A campaign total exceeds the reporting range.",
			);
		}
		rows.set(group, row);
	}
	return [...rows.values()];
}
