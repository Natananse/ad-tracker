import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import test from "node:test";

// With a migrated disposable database, set CONNECTIONS_TEST_DATABASE_URL and run
// pnpm --dir tooling/scripts exec tsx --test ../../packages/api/modules/connections/sync.integration.mjs
const databaseUrl = process.env.CONNECTIONS_TEST_DATABASE_URL;
const day = 86_400_000;
const dateKey = (time) => new Date(time).toISOString().slice(0, 10);

function insights(range, spend) {
	const rows = [];
	for (
		let date = Date.parse(range.since);
		date <= Date.parse(range.until);
		date += day
	) {
		rows.push({
			campaign_id: "123",
			campaign_name: "Autumn",
			account_currency: "USD",
			date_start: dateKey(date),
			spend,
			clicks: "1",
		});
	}
	return rows;
}

test("the sync worker resumes a 90-day backfill, publishes complete pages atomically and recovers from revoked access", {
	skip: !databaseUrl,
}, async (t) => {
	// Set the datasource before loading the production Prisma singleton.
	Object.assign(process.env, {
		DATABASE_URL: databaseUrl,
		DIRECT_URL: databaseUrl,
		CONNECTIONS_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
		META_APP_ID: "123",
		META_APP_SECRET: "integration-test",
		META_REDIRECT_URI:
			"https://example.invalid/api/connections/meta/callback",
		META_GRAPH_VERSION: "v27.0",
	});
	const require = createRequire(import.meta.url);
	const { db } = require("@repo/database");
	const { saveConnection } = require("./oauth.ts");
	const { syncConnection } = require("./sync.ts");
	const userIds = [randomUUID(), randomUUID()];
	const account = { id: "act_123", name: "Integration test account" };
	const connect = (userId, token) =>
		db.$transaction((tx) =>
			saveConnection(tx, { userId }, "meta", account, {
				accessToken: token,
				scopes: ["ads_read"],
			}),
		);
	t.after(async () => {
		try {
			await db.user.deleteMany({ where: { id: { in: userIds } } });
		} finally {
			await db.$disconnect();
		}
	});
	await db.user.createMany({
		data: userIds.map((id) => ({
			id,
			email: `${id}@example.invalid`,
			name: "Connector test",
			emailVerified: true,
			createdAt: new Date(),
			updatedAt: new Date(),
		})),
	});
	const primary = (await connect(userIds[0], "primary")).id;
	const other = (await connect(userIds[1], "other")).id;
	const status = (id) => db.connection.findUniqueOrThrow({ where: { id } });
	const days = (id) =>
		db.connectionDay.findMany({
			where: { connectionId: id },
			orderBy: { date: "asc" },
			select: { date: true, spend: true },
		});
	const dueNow = (id) =>
		db.connection.update({
			where: { id },
			data: { nextSyncAt: new Date(0) },
		});

	let mode = "regular";
	let spend = "1.00";
	const visits = [];
	let midPage;
	let stagedPages;
	t.mock.method(globalThis, "fetch", async (input, init) => {
		const url = new URL(input);
		const token = new Headers(init.headers).get("authorization");
		const range = JSON.parse(url.searchParams.get("time_range"));
		visits.push({ range, token, origin: url.origin, path: url.pathname });
		if (mode === "revoked") {
			return Response.json(
				{ error: { code: 190, message: "private provider message" } },
				{ status: 400 },
			);
		}
		if (mode === "interrupted") {
			if (url.searchParams.has("after")) {
				midPage = await days(primary);
				stagedPages = await db.connectionSyncPage.count({
					where: { connectionId: primary },
				});
				return Response.json({ error: { code: 100 } }, { status: 400 });
			}
			return Response.json({
				data: insights(range, "99.99"),
				paging: {
					next: "https://graph.facebook.com/next",
					cursors: { after: "page-2" },
				},
			});
		}
		return Response.json({
			data: insights(range, token === "Bearer other" ? "7.00" : spend),
		});
	});

	// Simulate the worker's wall-clock budget expiring after its first seven-day window.
	const actualNow = Date.now;
	const clock = t.mock.method(Date, "now", () => actualNow() + 91_000);
	await syncConnection(primary);
	clock.mock.restore();
	const paused = await status(primary);
	assert.equal(paused.status, "syncing");
	assert.equal(paused.syncLease, null);
	assert.equal(paused.lastSyncedAt, null);
	assert.ok(paused.syncedThrough < paused.backfillUntil);
	const target = paused.backfillUntil.getTime();
	const firstDate = Date.parse(dateKey(target)) - 89 * day;
	assert.equal(visits[0].range.since, dateKey(firstDate));
	assert.equal(paused.syncedThrough.getTime(), firstDate + 7 * day);
	const resumeRequest = visits.length;
	await syncConnection(primary);
	assert.equal(
		visits[resumeRequest].range.since,
		dateKey(paused.syncedThrough),
	);
	const done = await status(primary);
	assert.equal(done.status, "active");
	assert.equal(done.syncedThrough.getTime(), target);
	assert.equal(done.backfillUntil, null);
	assert.equal(done.requestedAt, null);
	assert.ok(done.lastSyncedAt);
	assert.ok(done.nextSyncAt > done.lastSyncedAt);
	const original = Array.from({ length: 90 }, (_, i) => ({
		date: dateKey(firstDate + i * day),
		spend: 100n,
	}));
	assert.deepEqual(await days(primary), original);

	// Both workspaces use the same external Meta account and the same campaign IDs.
	await syncConnection(other);
	const otherDays = await days(other);
	assert.equal(otherDays.length, 90);
	assert.ok(otherDays.every(({ spend }) => spend === 700n));
	assert.deepEqual(await days(primary), original);

	mode = "interrupted";
	await dueNow(primary);
	await syncConnection(primary);
	assert.ok(stagedPages > 0);
	assert.deepEqual(midPage, original);
	assert.deepEqual(await days(primary), original);
	assert.equal(
		await db.connectionSyncPage.count({ where: { connectionId: primary } }),
		0,
	);
	const interrupted = await status(primary);
	assert.equal(interrupted.status, "error");
	assert.equal(interrupted.syncedThrough.getTime(), target);
	assert.equal(
		interrupted.lastSyncedAt.getTime(),
		done.lastSyncedAt.getTime(),
	);

	mode = "regular";
	spend = "4.75";
	const retryRequest = visits.length;
	await dueNow(primary);
	await syncConnection(primary);
	const incrementalStart = dateKey(target - 3 * day);
	assert.equal(visits[retryRequest].range.since, incrementalStart);
	const corrected = original.map((row) =>
		row.date >= incrementalStart ? { ...row, spend: 475n } : row,
	);
	assert.deepEqual(await days(primary), corrected);
	assert.equal((await status(primary)).status, "active");

	mode = "revoked";
	await dueNow(primary);
	await syncConnection(primary);
	const revoked = await status(primary);
	assert.equal(revoked.status, "needs_reconnect");
	assert.match(revoked.lastError, /Reconnect/);
	assert.ok(!revoked.lastError.includes("private provider message"));
	const callsBeforeRetry = visits.length;
	await dueNow(primary);
	await syncConnection(primary);
	assert.equal(visits.length, callsBeforeRetry);
	assert.deepEqual(await days(primary), corrected);

	mode = "regular";
	assert.equal((await connect(userIds[0], "replacement")).id, primary);
	await syncConnection(primary);
	assert.equal(visits[callsBeforeRetry].token, "Bearer replacement");
	assert.equal((await status(primary)).status, "active");
	assert.ok((await days(primary)).every((row) => row.spend === 475n));
	assert.deepEqual(await days(other), otherDays);
	assert.ok(
		visits.every(
			({ origin, path }) =>
				origin === "https://graph.facebook.com" &&
				path.endsWith("/act_123/insights"),
		),
	);
});
