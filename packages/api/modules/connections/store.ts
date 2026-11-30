import type { Prisma } from "@repo/database";
import type { ProviderAdapter, SyncRange } from "./types";

/** Publish a complete provider window inside the same transaction as its cursor.
 * An interrupted download, concurrent disconnect, or stale worker cannot publish a partial window.
 */
export async function publishWindow(
	tx: Prisma.TransactionClient,
	id: string,
	lease: string,
	kind: ProviderAdapter["kind"],
	range: SyncRange,
) {
	const from = range.since.slice(0, 10);
	const to = range.until.slice(0, 10);
	const touched = await tx.$queryRaw<{ date: string }[]>`
		WITH incoming AS (
			SELECT item->>'key' AS key, item->>'date' AS date
			FROM connection_sync_page p, LATERAL jsonb_array_elements(p.rows) item
			WHERE p.connection_id = ${id} AND p.lease = ${lease}
		)
		SELECT date FROM incoming UNION
		SELECT f.date FROM connection_fact f
		WHERE f.connection_id = ${id} AND (f.key IN (SELECT key FROM incoming)
			OR (${kind === "ads"} AND f.date BETWEEN ${from} AND ${to}))
	`;
	if (kind === "ads") {
		// A complete Insights window supersedes rows a provider later retracts.
		await tx.connectionFact.deleteMany({
			where: { connectionId: id, date: { gte: from, lte: to } },
		});
	}
	await tx.$executeRaw`
		INSERT INTO connection_fact (connection_id, key, date, currency, channel, campaign, campaign_id, sales, refunds, spend, costs, orders, clicks)
		SELECT DISTINCT ON (r.key) ${id}, r.key, r.date, r.currency, r.channel, r.campaign, r."campaignId", r.sales, r.refunds, r.spend, r.costs, r.orders, r.clicks
		FROM connection_sync_page p, LATERAL jsonb_to_recordset(p.rows) AS r(key text, date text, currency text, channel text,
			campaign text, "campaignId" text, sales bigint, refunds bigint, spend bigint, costs bigint, orders integer, clicks bigint)
		WHERE p.connection_id = ${id} AND p.lease = ${lease}
		ORDER BY r.key, p.id DESC
		ON CONFLICT (connection_id, key) DO UPDATE SET
			date = EXCLUDED.date, currency = EXCLUDED.currency, channel = EXCLUDED.channel, campaign = EXCLUDED.campaign,
			campaign_id = EXCLUDED.campaign_id, sales = EXCLUDED.sales, refunds = EXCLUDED.refunds, spend = EXCLUDED.spend,
			costs = EXCLUDED.costs, orders = EXCLUDED.orders, clicks = EXCLUDED.clicks
	`;
	const dates = touched.map((row) => row.date);
	if (kind === "orders" && dates.length) {
		await tx.connectionFact.deleteMany({
			where: { connectionId: id, date: { in: dates }, orders: 0 },
		});
	}
	if (dates.length) {
		await tx.$executeRaw`
			WITH grouped AS MATERIALIZED (
				SELECT connection_id, date, channel, currency, COALESCE('id:' || campaign_id, 'name:' || campaign) AS campaign_key,
					MAX(campaign) AS campaign, MAX(campaign_id) AS campaign_id, SUM(sales) AS sales, SUM(refunds) AS refunds,
					CASE WHEN COUNT(spend) = COUNT(*) THEN SUM(spend) END AS spend,
					CASE WHEN COUNT(costs) = COUNT(*) THEN SUM(costs) END AS costs, SUM(orders) AS orders, SUM(clicks) AS clicks
				FROM connection_fact
				WHERE connection_id = ${id} AND date = ANY(${dates}::text[])
				GROUP BY connection_id, date, channel, currency, COALESCE('id:' || campaign_id, 'name:' || campaign)
			), stale AS (
				DELETE FROM connection_day d WHERE d.connection_id = ${id} AND d.date = ANY(${dates}::text[])
				AND NOT EXISTS (SELECT 1 FROM grouped g WHERE (d.date,d.channel,d.campaign_key,d.currency) = (g.date,g.channel,g.campaign_key,g.currency))
			)
			INSERT INTO connection_day (connection_id,date,channel,currency,campaign_key,campaign,campaign_id,sales,refunds,spend,costs,orders,clicks)
			SELECT connection_id,date,channel,currency,campaign_key,campaign,campaign_id,sales,refunds,spend,costs,orders,clicks FROM grouped
			ON CONFLICT (connection_id,date,channel,campaign_key,currency) DO UPDATE SET
				campaign=EXCLUDED.campaign,campaign_id=EXCLUDED.campaign_id,sales=EXCLUDED.sales,refunds=EXCLUDED.refunds,
				spend=EXCLUDED.spend,costs=EXCLUDED.costs,orders=EXCLUDED.orders,clicks=EXCLUDED.clicks
		`;
	}
	await tx.connectionSyncPage.deleteMany({
		where: { connectionId: id, lease },
	});
}
