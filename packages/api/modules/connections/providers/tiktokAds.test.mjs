import assert from "node:assert/strict";
import test from "node:test";
import { tiktokAds } from "./tiktokAds.ts";

const account = { id: "9007199254740993982", name: "Test advertiser" };
const tokens = { accessToken: "fixture-access", scopes: ["44"] };
const range = {
	since: "2026-11-01T12:00:00.000Z",
	until: "2026-11-07T12:00:00.000Z",
	initial: true,
};
const authParams = new URLSearchParams({
	state: "state",
	auth_code: "one-use-code",
	code: "unused",
});
const callback = () => tiktokAds.handleCallback(authParams, { state: "state" });
const ok = (data) => Response.json({ code: 0, data });

function enable(t) {
	for (const [name, value] of Object.entries({
		TIKTOK_APP_ID: "123456",
		TIKTOK_APP_SECRET: "fixture-secret",
		TIKTOK_REDIRECT_URI:
			"https://test.example/api/connections/tiktok-ads/callback",
	})) {
		const previous = process.env[name];
		process.env[name] = value;
		t.after(() => {
			if (previous === undefined) {
				delete process.env[name];
			} else {
				process.env[name] = previous;
			}
		});
	}
}

function row(id = "8234567890123456789", date = "2026-11-02", metrics = {}) {
	return {
		dimensions: { campaign_id: id, stat_time_day: date },
		metrics: {
			campaign_name: "November sale",
			currency: "USD",
			clicks: "7",
			spend: "16.285",
			...metrics,
		},
	};
}

function page(list, number = 1, pages = 1, total = list.length) {
	return {
		list,
		page_info: {
			page: number,
			page_size: 1000,
			total_page: pages,
			total_number: total,
		},
		extra_info: {},
	};
}

async function collect(interval = range) {
	const facts = [];
	for await (const batch of tiktokAds.fetchData(account, tokens, interval)) {
		facts.push(...batch);
	}
	return facts;
}

test("TikTok uses advertiser authorization, marked state and read-only report access, with the full set of authorized advertiser IDs", async (t) => {
	enable(t);
	const url = new URL(tiktokAds.getAuthUrl({ state: "state" }));
	assert.equal(
		url.origin + url.pathname,
		"https://business-api.tiktok.com/portal/auth",
	);
	assert.deepEqual(Object.fromEntries(url.searchParams), {
		app_id: "123456",
		redirect_uri: process.env.TIKTOK_REDIRECT_URI,
		state: "state",
	});
	t.mock.method(globalThis, "fetch", async (url, init) => {
		assert.equal(
			String(url),
			"https://business-api.tiktok.com/open_api/v2.0/oauth2/access_token/",
		);
		assert.equal(init.method, "POST");
		assert.deepEqual(JSON.parse(init.body), {
			app_id: "123456",
			secret: "fixture-secret",
			auth_code: "one-use-code",
			is_long_term: true,
			return_advertiser_ids: true,
		});
		return ok({
			access_token: "fixture-access",
			advertiser_ids: [account.id, "99", account.id],
			scope: [44],
		});
	});
	const { accounts, tokens: grant } = await callback();
	assert.deepEqual(grant, tokens);
	assert.deepEqual(accounts, [
		{ id: account.id, name: `Advertiser ${account.id}` },
		{ id: "99", name: "Advertiser 99" },
	]);
});

test("TikTok rejects mismatched state, missing accepted advertisers and declined reporting grants", async (t) => {
	enable(t);
	const mock = t.mock.method(globalThis, "fetch", async () =>
		ok({ access_token: "token", advertiser_ids: [account.id], scope: [1] }),
	);
	await assert.rejects(
		tiktokAds.handleCallback(authParams, { state: "different" }),
		{ code: "needs_reconnect" },
	);
	assert.equal(mock.mock.callCount(), 0);
	await assert.rejects(callback(), { code: "needs_reconnect" });
	mock.mock.mockImplementation(async () =>
		ok({ access_token: "token", advertiser_ids: [], scope: [4] }),
	);
	await assert.rejects(callback(), { code: "needs_reconnect" });
	mock.mock.mockImplementation(async () =>
		ok({ access_token: "token", advertiser_ids: [account.id], scope: [4] }),
	);
	assert.deepEqual((await callback()).tokens.scopes, ["4"]);
});

test("TikTok reads all report pages over inclusive advertiser days and preserves exact campaign IDs, destination clicks and currency precision", async (t) => {
	const seen = [];
	t.mock.method(globalThis, "fetch", async (url, init) => {
		assert.equal(
			String(url),
			"https://business-api.tiktok.com/open_api/v2.0/report/integrated/get/",
		);
		assert.equal(init.method, "POST");
		assert.equal(
			new Headers(init.headers).get("Access-Token"),
			tokens.accessToken,
		);
		const body = JSON.parse(init.body);
		assert.deepEqual(body.advertiser_ids, [account.id]);
		assert.deepEqual(body.dimensions, ["campaign_id", "stat_time_day"]);
		assert.deepEqual(body.metrics, [
			"campaign_name",
			"currency",
			"spend",
			"clicks",
		]);
		assert.deepEqual(body.filtering, [
			{
				field_name: "campaign_status",
				filter_type: "IN",
				filter_values: ["STATUS_ALL"],
			},
		]);
		assert.equal(body.query_in_utc0, false);
		seen.push([body.start_date, body.end_date, body.page]);
		if (body.start_date === "2026-12-01") {
			return ok(
				page([
					row("77", "2026-12-01", {
						currency: "KWD",
						spend: "0.1235",
						clicks: "0",
					}),
				]),
			);
		}
		return ok(
			body.page === 1
				? page([row()], 1, 2, 2)
				: page(
						[
							row("88", "2026-11-15", {
								currency: "JPY",
								spend: "100.5",
							}),
						],
						2,
						2,
						2,
					),
		);
	});
	const facts = await collect({ ...range, until: "2026-12-02T23:59:00Z" });
	assert.equal(tiktokAds.clickLabel, "TikTok destination clicks");
	assert.deepEqual(seen, [
		["2026-11-01", "2026-11-30", 1],
		["2026-11-01", "2026-11-30", 2],
		["2026-12-01", "2026-12-02", 1],
	]);
	assert.deepEqual(facts[0], {
		key: "8234567890123456789/2026-11-02",
		date: "2026-11-02",
		channel: "TikTok Ads",
		campaign: "November sale",
		campaignId: "8234567890123456789",
		currency: "USD",
		spend: 1629,
		sales: 0,
		refunds: 0,
		costs: 0,
		orders: 0,
		clicks: 7,
	});
	assert.equal(facts[1].spend, 101);
	assert.equal(facts[2].spend, 124);
	assert.equal(facts[2].clicks, 0);
});

test("TikTok distinguishes zero spend, unavailable spend, empty results and invalid currency", async (t) => {
	let response = page([
		row("1", undefined, { spend: "0" }),
		row("2", undefined, { spend: "-" }),
	]);
	t.mock.method(globalThis, "fetch", async () => ok(response));
	assert.deepEqual(
		(await collect()).map((f) => f.spend),
		[0, null],
	);
	response = page([], 1, 0, 0);
	assert.deepEqual(await collect(), []);
	response = page([row("3", undefined, { currency: "ZZZ" })]);
	await assert.rejects(collect(), { code: "error" });
});

test("TikTok rejects truncated, duplicated, out-of-window or incomplete pages before they can replace a sync window", async (t) => {
	let response;
	t.mock.method(globalThis, "fetch", async () => ok(response));
	for (response of [
		{
			...page([row()]),
			extra_info: {
				search_ads_throttle: "limited to the most recent IDs",
			},
		},
		page([row(), row()]),
		page([row("12", "2026-10-31")]),
		page([row()], 1, 1, 2),
		page([], 3, 3, 2),
		page([], 1, 2, 2),
	]) {
		await assert.rejects(collect(), { code: "error" });
	}
});

test("TikTok distinguishes a revoked token, app approval requirements and temporary provider errors", async (t) => {
	let body;
	t.mock.method(globalThis, "fetch", async () => Response.json(body));
	for (const [error, type] of [
		[
			{
				code: 40105,
				message: "invalid token contents should stay private",
			},
			"needs_reconnect",
		],
		[
			{ code: 40101, message: "Invalid app ID and secret" },
			"setup_required",
		],
		[
			{
				code: 40001,
				message:
					"The developer application is not approved for reporting",
			},
			"setup_required",
		],
		[
			{
				code: 40124,
				message: "The developer profile is not filled in and approved.",
			},
			"setup_required",
		],
		[
			{
				code: 40125,
				message: "The developer does not have the permission.",
			},
			"setup_required",
		],
		[{ code: 40101, message: "Invalid auth_code" }, "needs_reconnect"],
		[{ code: 40100, message: "too many requests" }, "error"],
	]) {
		body = error;
		await assert.rejects(
			collect(),
			(failure) =>
				failure.code === type &&
				!failure.message.includes(error.message),
		);
	}
	await assert.rejects(tiktokAds.refreshToken(account, tokens), {
		code: "needs_reconnect",
	});
});

test("TikTok verifies reporting access for the selected advertiser before a connection is accepted", async (t) => {
	const mock = t.mock.method(globalThis, "fetch", async (url, init) => {
		assert.match(String(url), /v2\.0\/report\/integrated\/get\/$/);
		assert.equal(
			new Headers(init.headers).get("Access-Token"),
			tokens.accessToken,
		);
		const body = JSON.parse(init.body);
		assert.equal(body.page_size, 1);
		assert.deepEqual(body.advertiser_ids, [account.id]);
		assert.equal(body.start_date, body.end_date);
		return ok(page([], 1, 0, 0));
	});
	await tiktokAds.verifyAccount(account, tokens);
	mock.mock.mockImplementation(async () =>
		Response.json({ code: 40001, message: "unauthorized advertiser" }),
	);
	await assert.rejects(tiktokAds.verifyAccount(account, tokens), {
		code: "needs_reconnect",
	});
});
