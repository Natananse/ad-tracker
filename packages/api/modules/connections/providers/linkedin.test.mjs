import assert from "node:assert/strict";
import test from "node:test";
import { linkedin } from "./linkedin.ts";

const redirect = "https://reports.example/api/connections/linkedin/callback";
const account = { id: "14", name: "North" };
const tokens = {
	accessToken: "access",
	refreshToken: "previous",
	scopes: ["r_ads", "r_ads_reporting"],
};
const range = {
	since: "2026-11-24T05:00:00Z",
	until: "2026-11-24T23:59:59Z",
	initial: false,
};
const date = { year: 2026, month: 11, day: 24 };
const sample = {
	dateRange: { start: date, end: date },
	pivotValues: ["urn:li:sponsoredCampaign:101"],
	costInLocalCurrency: "1.2345",
	clicks: 3,
};

function setup(t) {
	for (const [key, value] of Object.entries({
		LINKEDIN_CLIENT_ID: "client",
		LINKEDIN_CLIENT_SECRET: "secret",
		LINKEDIN_REDIRECT_URI: redirect,
		LINKEDIN_API_VERSION: "202611",
	})) {
		const original = process.env[key];
		process.env[key] = value;
		t.after(() => {
			if (original === undefined) {
				delete process.env[key];
			} else {
				process.env[key] = original;
			}
		});
	}
}

const grant = {
	access_token: "access",
	expires_in: 3600,
	refresh_token: "refresh",
	scope: "r_ads,r_ads_reporting",
};
const next = { nextPageToken: "cursor+/=" };
const campaign = (id) => ({
	id,
	account: "urn:li:sponsoredAccount:14",
	name: `Campaign ${id}`,
});

test("LinkedIn redeems a member code, checks scopes and follows account cursors", async (t) => {
	setup(t);
	const authorize = new URL(linkedin.getAuthUrl({ state: "abc" }));
	assert.equal(authorize.origin, "https://www.linkedin.com");
	assert.equal(authorize.searchParams.get("state"), "abc");
	assert.equal(authorize.searchParams.get("scope"), "r_ads r_ads_reporting");
	assert.equal(authorize.searchParams.get("redirect_uri"), redirect);
	const calls = [];
	t.mock.method(globalThis, "fetch", async (input, init) => {
		const url = new URL(input);
		calls.push(url.pathname);
		if (url.pathname === "/oauth/v2/accessToken") {
			assert.equal(init.method, "POST");
			assert.equal(url.origin, "https://www.linkedin.com");
			assert.equal(init.body.get("client_secret"), "secret");
			assert.equal(init.body.get("code"), "code");
			assert.equal(init.body.get("redirect_uri"), redirect);
			return Response.json(grant);
		}
		assert.equal(url.origin, "https://api.linkedin.com");
		assert.equal(url.searchParams.get("q"), "search");
		const headers = new Headers(init.headers);
		assert.equal(headers.get("authorization"), "Bearer access");
		assert.equal(headers.get("LinkedIn-Version"), "202611");
		assert.equal(headers.get("X-Restli-Protocol-Version"), "2.0.0");
		if (url.searchParams.has("pageToken")) {
			assert.equal(url.searchParams.get("pageToken"), next.nextPageToken);
			return Response.json({
				elements: [{ id: 15, name: "South" }],
				metadata: {},
			});
		}
		return Response.json({
			elements: [{ id: 14, name: "North" }],
			metadata: next,
		});
	});
	const result = await linkedin.handleCallback(
		new URLSearchParams({ code: "code" }),
		{ state: "abc" },
	);
	assert.deepEqual(result.accounts, [account, { id: "15", name: "South" }]);
	assert.equal(result.tokens.refreshToken, "refresh");
	assert.ok(result.tokens.expiresAt > new Date());
	assert.deepEqual(result.tokens.scopes, tokens.scopes);
	assert.deepEqual(calls, [
		"/oauth/v2/accessToken",
		"/rest/adAccounts",
		"/rest/adAccounts",
	]);
});

test("LinkedIn refresh rotates or retains a grant and handles missing scopes, expired tokens and setup errors", async (t) => {
	setup(t);
	let response = grant;
	let status = 200;
	t.mock.method(globalThis, "fetch", async (input, init) => {
		assert.equal(new URL(input).pathname, "/oauth/v2/accessToken");
		assert.equal(init.body.get("grant_type"), "refresh_token");
		assert.equal(init.body.get("refresh_token"), "previous");
		return Response.json(response, { status });
	});
	assert.equal(
		(await linkedin.refreshToken(account, tokens)).refreshToken,
		"refresh",
	);
	response = { ...grant, refresh_token: undefined, scope: undefined };
	assert.equal(
		(await linkedin.refreshToken(account, tokens)).refreshToken,
		"previous",
	);
	response = { ...grant, scope: "r_ads" };
	await assert.rejects(linkedin.refreshToken(account, tokens), {
		code: "needs_reconnect",
	});
	await assert.rejects(
		linkedin.refreshToken(account, { ...tokens, refreshToken: undefined }),
		{ code: "needs_reconnect" },
	);
	response = { error: "invalid_request" };
	status = 400;
	await assert.rejects(linkedin.refreshToken(account, tokens), {
		code: "needs_reconnect",
	});
	response = { error: "invalid_scope" };
	await assert.rejects(linkedin.refreshToken(account, tokens), {
		code: "setup_required",
	});
});

async function rows(window = range) {
	const facts = [];
	for await (const page of linkedin.fetchData(account, tokens, window)) {
		facts.push(...page);
	}
	return facts;
}

test("LinkedIn reads each campaign metadata page and bounds daily analytics by campaign and date", async (t) => {
	setup(t);
	let searches = 0;
	const windows = [];
	t.mock.method(globalThis, "fetch", async (input) => {
		const url = new URL(input);
		assert.equal(url.origin, "https://api.linkedin.com");
		if (url.pathname === "/rest/adAccounts/14") {
			return Response.json({ id: 14, currency: "KWD" });
		}
		if (url.pathname === "/rest/adAccounts/14/adCampaigns") {
			searches++;
			assert.match(url.searchParams.get("search"), /ARCHIVED/);
			return url.searchParams.get("pageToken") === next.nextPageToken
				? Response.json({ elements: [campaign(102)], metadata: {} })
				: Response.json({ elements: [campaign(101)], metadata: next });
		}
		assert.equal(url.pathname, "/rest/adAnalytics");
		assert.equal(url.searchParams.get("pivot"), "CAMPAIGN");
		assert.equal(url.searchParams.get("timeGranularity"), "DAILY");
		assert.match(
			url.searchParams.get("fields"),
			/costInLocalCurrency,clicks/,
		);
		const urn = url.searchParams.get("campaigns").slice(5, -1);
		const dateRange = url.searchParams.get("dateRange");
		windows.push([urn, dateRange]);
		if (dateRange.includes("start:(year:2026,month:12,day:1)")) {
			return Response.json({ elements: [] });
		}
		return Response.json({
			elements: [
				{
					...sample,
					pivotValues: [urn],
					...(urn.endsWith(":102")
						? { costInLocalCurrency: null, clicks: 0 }
						: {}),
				},
			],
		});
	});
	const result = await rows({ ...range, until: "2026-12-01T18:00:00Z" });
	assert.equal(searches, 2);
	assert.equal(windows.length, 4);
	assert.match(
		windows[0][1],
		/start:\(year:2026,month:11,day:24\),end:\(year:2026,month:11,day:30\)/,
	);
	assert.match(windows[1][1], /end:\(year:2026,month:12,day:1\)/);
	assert.deepEqual(result[0], {
		key: "101/2026-11-24",
		campaignId: "101",
		campaign: "Campaign 101",
		date: "2026-11-24",
		channel: "LinkedIn Ads",
		currency: "KWD",
		spend: 1235,
		clicks: 3,
		sales: 0,
		refunds: 0,
		costs: 0,
		orders: 0,
	});
	assert.equal(result[1].key, "102/2026-11-24");
	assert.equal(result[1].spend, null);
	assert.equal(result[1].clicks, 0);
});

test("LinkedIn preserves confirmed zero and rejects partial, duplicate, invalid or out-of-scope reports", async (t) => {
	setup(t);
	let insight = { elements: [{ ...sample, costInLocalCurrency: "0" }] };
	let access = true;
	t.mock.method(globalThis, "fetch", async (input) => {
		const url = new URL(input);
		if (!access) {
			return Response.json({}, { status: 403 });
		}
		if (url.pathname === "/rest/adAccounts/14") {
			return Response.json({ id: 14, currency: "USD" });
		}
		if (url.pathname === "/rest/adAccounts/14/adCampaigns") {
			return Response.json({ elements: [campaign(101)] });
		}
		return Response.json(insight);
	});
	assert.equal((await rows())[0].spend, 0);
	for (const bad of [
		{ elements: [sample, sample] },
		{ elements: [{ ...sample, clicks: -1 }] },
		{
			elements: [
				{
					...sample,
					dateRange: {
						start: { ...date, day: 23 },
						end: { ...date, day: 23 },
					},
				},
			],
		},
		{
			elements: [
				{ ...sample, pivotValues: ["urn:li:sponsoredCampaign:888"] },
			],
		},
		{ elements: [sample], paging: { links: [{ rel: "next" }] } },
	]) {
		insight = bad;
		await assert.rejects(rows(), { code: "error" });
	}
	access = false;
	await assert.rejects(rows(), { code: "needs_reconnect" });
});

test("LinkedIn verifies the selected account's reporting grant even if the account has no spend", async (t) => {
	setup(t);
	let allowed = false;
	t.mock.method(globalThis, "fetch", async (endpoint, init) => {
		const url = new URL(endpoint);
		assert.equal(url.pathname, "/rest/adAnalytics");
		assert.equal(
			url.searchParams.get("accounts"),
			"List(urn:li:sponsoredAccount:14)",
		);
		assert.equal(
			new Headers(init.headers).get("authorization"),
			"Bearer access",
		);
		return allowed
			? Response.json({ elements: [] })
			: new Response(null, { status: 403 });
	});
	await assert.rejects(linkedin.verifyAccount(account, tokens), {
		code: "needs_reconnect",
	});
	allowed = true;
	await linkedin.verifyAccount(account, tokens);
});
