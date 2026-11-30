import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { PrismaClient } from "@prisma/client";
import {
	readCampaignReport,
	replaceCampaignReport,
} from "./campaign-reports.ts";

const databaseUrl = process.env.CONNECTIONS_TEST_DATABASE_URL;

test("CSV reports persist and replace attribution with SQL NULL and retain legacy CSV rows", {
	skip: !databaseUrl,
}, async (t) => {
	const db = new PrismaClient({ datasourceUrl: databaseUrl });
	const userId = randomUUID();
	const scope = { userId };
	t.after(async () => {
		try {
			await db.user.deleteMany({ where: { id: userId } });
		} finally {
			await db.$disconnect();
		}
	});
	await db.user.create({
		data: {
			id: userId,
			name: "Campaign report test",
			email: `${userId}@example.invalid`,
			emailVerified: true,
			createdAt: new Date(),
			updatedAt: new Date(),
		},
	});

	const row = {
		date: "2026-11-20",
		channel: "Meta Ads",
		campaign: "Winter",
		currency: "USD",
		sales: 1000,
		refunds: 0,
		spend: 125,
		costs: null,
		orders: 1,
	};
	const save = (revision, fact, source) =>
		db.$transaction((tx) =>
			replaceCampaignReport(tx, scope, revision, [fact], source),
		);
	async function assertCsv(revision, fact) {
		assert.ok(revision);
		assert.deepEqual(
			await db.$queryRaw`SELECT "attributionSource" IS NULL AS cleared
				FROM campaign_report WHERE "userId" = ${userId}`,
			[{ cleared: true }],
		);
		assert.deepEqual(await readCampaignReport(db, scope), {
			revision,
			rows: [fact],
			attributionSource: null,
		});
	}

	const first = await save(null, row, null);
	await assertCsv(first, row);

	await db.$executeRaw`UPDATE campaign_report SET "attributionSource" = '{}'::jsonb
		WHERE "userId" = ${userId}`;
	assert.deepEqual(await readCampaignReport(db, scope), {
		revision: first,
		rows: [row],
		attributionSource: null,
	});

	const { date, channel, campaign } = row;
	const source = {
		model: "last-click",
		windowDays: 7,
		snapshot: {
			currency: row.currency,
			orders: [],
			spend: [{ date, channel, campaign, amount: row.spend }],
		},
	};
	const imported = await save(first, row, source);
	assert.ok(imported);
	assert.deepEqual(
		(await readCampaignReport(db, scope)).attributionSource,
		source,
	);

	const replacement = { ...row, campaign: "Spring", spend: 0 };
	await assertCsv(await save(imported, replacement, null), replacement);
});
