import assert from "node:assert/strict";
import test from "node:test";
import { googleAds, normalizeGoogleCampaign } from "./googleAds.ts";

const requiredScope = "https://www.googleapis.com/auth/adwords";
const root = "1234567890";
const client = "9876543210";
const blocked = "1112223334";
const tokens = {
	accessToken: "test-access",
	refreshToken: "test-refresh",
	scopes: [requiredScope],
};
const account = { id: client, name: "Main store" };
const range = {
	since: "2026-11-01T12:00:00Z",
	until: "2026-11-07T12:00:00Z",
	initial: true,
};
const row = {
	campaign: { id: "87654", name: "Launch" },
	customer: { currencyCode: "USD" },
	segments: { date: "2026-11-07" },
	metrics: { costMicros: "123455000", clicks: "103" },
};
const grantResult = {
	access_token: tokens.accessToken,
	refresh_token: tokens.refreshToken,
	scope: requiredScope,
	expires_in: 3600,
};
const code = new URLSearchParams({ code: "sample-code" });
function configure(t) {
	for (const [name, value] of Object.entries({
		GOOGLE_ADS_CLIENT_ID: "fixture-client",
		GOOGLE_ADS_CLIENT_SECRET: "fixture-secret",
		GOOGLE_ADS_REDIRECT_URI:
			"http://localhost:3000/api/connections/google-ads/callback",
		GOOGLE_ADS_API_VERSION: "v26",
	})) {
		const before = process.env[name];
		process.env[name] = value;
		t.after(() => {
			if (before === undefined) {
				delete process.env[name];
			} else {
				process.env[name] = before;
			}
		});
	}
}
const denied = (reason = "USER_PERMISSION_DENIED") =>
	Response.json(
		{
			error: {
				details: [
					{ errors: [{ errorCode: { authorizationError: reason } }] },
				],
			},
		},
		{ status: 403 },
	);
const read = async () => {
	const facts = [];
	for await (const rows of googleAds.fetchData(account, tokens, range)) {
		facts.push(...rows);
	}
	return facts;
};

test("Google Ads uses currency-specific minor units without losing micro precision, campaign identity or measured zero", () => {
	assert.deepEqual(normalizeGoogleCampaign(row), {
		key: "87654/2026-11-07",
		date: "2026-11-07",
		channel: "Google Ads",
		campaign: "Launch",
		currency: "USD",
		campaignId: "87654",
		sales: 0,
		orders: 0,
		refunds: 0,
		costs: 0,
		spend: 12346,
		clicks: 103,
	});
	for (const [currencyCode, costMicros, expected] of [
		["KWD", "1000500", 1001],
		["JPY", "1499999", 1],
		["USD", "0", 0],
		["USD", undefined, null],
	]) {
		const next = normalizeGoogleCampaign({
			...row,
			customer: { currencyCode },
			metrics: { costMicros, clicks: "0" },
		});
		assert.equal(next.spend, expected);
		assert.equal(next.clicks, 0);
	}
	assert.equal(
		normalizeGoogleCampaign({
			...row,
			campaign: { id: "87654", name: "Renamed" },
		}).key,
		normalizeGoogleCampaign(row).key,
	);
	for (const metrics of [
		{ costMicros: "bad", clicks: "0" },
		{ costMicros: "1", clicks: "9007199254740992" },
		{ costMicros: "0" },
	]) {
		assert.throws(() => normalizeGoogleCampaign({ ...row, metrics }));
	}
});

test("OAuth validates reporting access on direct and indirect accounts, skips denied clients, and returns a renewable grant", async (t) => {
	configure(t);
	const url = new URL(googleAds.getAuthUrl({ state: "signed-state" }));
	assert.equal(url.origin, "https://accounts.google.com");
	assert.equal(url.searchParams.get("state"), "signed-state");
	assert.equal(url.searchParams.get("scope"), requiredScope);
	assert.equal(url.searchParams.get("access_type"), "offline");
	assert.equal(url.searchParams.get("prompt"), "consent");
	const probed = [];
	t.mock.method(globalThis, "fetch", async (input, init) => {
		const target = new URL(input);
		if (target.hostname === "oauth2.googleapis.com") {
			assert.equal(init.body.get("code"), "sample-code");
			assert.equal(init.body.get("client_secret"), "fixture-secret");
			assert.equal(
				init.body.get("redirect_uri"),
				url.searchParams.get("redirect_uri"),
			);
			return Response.json(grantResult);
		}
		assert.equal(target.hostname, "googleads.googleapis.com");
		assert.match(target.pathname, /^\/v26\//);
		const headers = new Headers(init.headers);
		assert.equal(headers.get("authorization"), "Bearer test-access");
		if (target.pathname.endsWith("listAccessibleCustomers")) {
			return Response.json({
				resourceNames: [`customers/${root}`, `customers/${client}`],
			});
		}
		const body = JSON.parse(init.body);
		const id = target.pathname.split("/")[3];
		if (body.query.includes("FROM customer LIMIT")) {
			return Response.json({
				results: [
					{
						customer: {
							id,
							manager: id === root,
							status: "ENABLED",
							descriptiveName:
								id === root ? "Agency" : "Main store",
						},
					},
				],
			});
		}
		if (body.query.includes("FROM customer_client")) {
			assert.equal(headers.get("login-customer-id"), root);
			assert.doesNotMatch(body.query, /customer_client\.level\s*(=|<)/);
			assert.equal(body.pageSize, undefined);
			const child = {
				id: body.pageToken ? blocked : client,
				status: "ENABLED",
				manager: false,
				descriptiveName: body.pageToken ? "Other" : "Main store",
			};
			return Response.json({
				results: [{ customerClient: child }],
				nextPageToken: body.pageToken ? undefined : "page2",
			});
		}
		assert.match(body.query, /metrics.clicks FROM campaign LIMIT 1/);
		probed.push(id);
		return id === blocked
			? denied()
			: Response.json({ fieldMask: "campaign.id,metrics.clicks" });
	});
	const grant = await googleAds.handleCallback(code, {
		state: "signed-state",
	});
	assert.deepEqual(grant.accounts, [account]);
	assert.deepEqual(probed.sort(), [blocked, client].sort());
	assert.equal(grant.tokens.refreshToken, tokens.refreshToken);
	assert.ok(grant.tokens.expiresAt > new Date());
});

test("Managed report reads resolve the authorized login customer, keep every query identical across pages, and publish complete daily clicks and spend", async (t) => {
	configure(t);
	const seen = [];
	t.mock.method(globalThis, "fetch", async (input, init) => {
		const url = new URL(input);
		assert.equal(url.hostname, "googleads.googleapis.com");
		if (url.pathname.endsWith("listAccessibleCustomers")) {
			return Response.json({ resourceNames: [`customers/${root}`] });
		}
		const login = new Headers(init.headers).get("login-customer-id");
		if (!login) {
			return denied();
		}
		assert.equal(login, root);
		const body = JSON.parse(init.body);
		assert.equal(url.pathname, `/v26/customers/${client}/googleAds:search`);
		seen.push(body);
		return Response.json({
			results: [
				body.pageToken
					? { ...row, campaign: { id: "23", name: "Search" } }
					: row,
			],
			nextPageToken: body.pageToken ? undefined : "opaque",
		});
	});
	const facts = await read();
	assert.deepEqual(
		facts.map((f) => f.key),
		["87654/2026-11-07", "23/2026-11-07"],
	);
	assert.equal(seen.length, 2);
	assert.match(
		seen[0].query,
		/segments.date BETWEEN '2026-11-01' AND '2026-11-07'/,
	);
	assert.deepEqual(seen[1], { ...seen[0], pageToken: "opaque" });
});

test("Refresh retains the previous refresh token unless rotated and requires the reporting scope", async (t) => {
	configure(t);
	let response = { access_token: "rotated-access", expires_in: 3600 };
	t.mock.method(globalThis, "fetch", async (input, init) => {
		assert.equal(input, "https://oauth2.googleapis.com/token");
		assert.equal(init.body.get("refresh_token"), "test-refresh");
		return Response.json(response);
	});
	assert.equal(
		(await googleAds.refreshToken(account, tokens)).refreshToken,
		"test-refresh",
	);
	response = {
		...response,
		refresh_token: "rotated-refresh",
		scope: requiredScope,
	};
	assert.equal(
		(await googleAds.refreshToken(account, tokens)).refreshToken,
		"rotated-refresh",
	);
	response = { ...response, scope: "email" };
	await assert.rejects(googleAds.refreshToken(account, tokens), {
		code: "needs_reconnect",
	});
});

test("Failed exchange, missing offline access, and missing Cloud project approval never produce accounts", async (t) => {
	configure(t);
	let response = () =>
		Response.json({ error: "invalid_grant" }, { status: 400 });
	t.mock.method(globalThis, "fetch", () => response());
	await assert.rejects(googleAds.handleCallback(code, {}), {
		code: "needs_reconnect",
	});
	response = () =>
		Response.json({ ...grantResult, refresh_token: undefined });
	await assert.rejects(googleAds.handleCallback(code, {}), {
		code: "needs_reconnect",
	});
	response = () => Response.json({ ...grantResult, scope: "openid" });
	await assert.rejects(googleAds.handleCallback(code, {}), {
		code: "needs_reconnect",
	});
	response = () => denied("CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION");
	await assert.rejects(read(), { code: "setup_required" });
});

test("Malformed pages, repeated cursors, and out-of-window reports fail without silently completing the window", async (t) => {
	configure(t);
	let page = {};
	t.mock.method(globalThis, "fetch", () => Response.json(page));
	await assert.rejects(read(), { code: "error" });
	page = { nextPageToken: "same", results: [row] };
	await assert.rejects(read(), { code: "error" });
	page = { results: [{ ...row, segments: { date: "2026-11-08" } }] };
	await assert.rejects(read(), { code: "error" });
	page = { fieldMask: "campaign.id,metrics.costMicros" };
	assert.deepEqual(await read(), []);
});

test("A test-only Cloud project can connect its readable test customer even when the login also owns production accounts", async (t) => {
	configure(t);
	let roots = [blocked, client];
	t.mock.method(globalThis, "fetch", async (input, init) => {
		const url = new URL(input);
		if (url.hostname === "oauth2.googleapis.com") {
			return Response.json(grantResult);
		}
		if (url.pathname.endsWith("listAccessibleCustomers")) {
			return Response.json({
				resourceNames: roots.map((id) => `customers/${id}`),
			});
		}
		if (url.pathname.includes(blocked)) {
			return denied("CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION");
		}
		if (JSON.parse(init.body).query.includes("FROM customer LIMIT 1")) {
			return Response.json({
				results: [
					{
						customer: {
							id: client,
							descriptiveName: "Main store",
							manager: false,
							status: "ENABLED",
						},
					},
				],
			});
		}
		return Response.json({ fieldMask: "campaign.id,metrics.clicks" });
	});
	assert.deepEqual((await googleAds.handleCallback(code, {})).accounts, [
		account,
	]);
	roots = [blocked];
	await assert.rejects(googleAds.handleCallback(code, {}), {
		code: "setup_required",
	});
});
