import assert from "node:assert/strict";
import test from "node:test";
import { meta, normalizeMetaInsight } from "./meta.ts";

const insight = {
	campaign_id: "344",
	campaign_name: "Autumn sale",
	account_currency: "USD",
	date_start: "2026-11-03",
	clicks: "17",
	spend: "102.51",
};
const account = { id: "act_122", name: "Downtown" };
const tokens = { accessToken: "demo-token", scopes: ["ads_read"] };

function useConfig(t) {
	for (const [name, value] of Object.entries({
		META_APP_ID: "123",
		META_APP_SECRET: "unit-secret",
		META_REDIRECT_URI:
			"http://localhost:3000/api/connections/meta/callback",
	})) {
		const old = process.env[name];
		process.env[name] = value;
		t.after(() => {
			if (old === undefined) {
				delete process.env[name];
			} else {
				process.env[name] = old;
			}
		});
	}
}

test("Meta Insights translates money with the account currency and preserves measured clicks and stable campaign IDs", () => {
	assert.deepEqual(normalizeMetaInsight(insight), {
		key: "344/2026-11-03",
		date: "2026-11-03",
		currency: "USD",
		channel: "Meta Ads",
		campaign: "Autumn sale",
		campaignId: "344",
		sales: 0,
		refunds: 0,
		spend: 10251,
		costs: 0,
		orders: 0,
		clicks: 17,
	});
	assert.equal(
		normalizeMetaInsight({
			...insight,
			account_currency: "JPY",
			spend: "0",
		}).spend,
		0,
	);
	assert.equal(
		normalizeMetaInsight({
			...insight,
			account_currency: "KWD",
			spend: "1.125",
		}).spend,
		1125,
	);
	assert.equal(
		normalizeMetaInsight({ ...insight, campaign_name: "Renamed" }).key,
		normalizeMetaInsight(insight).key,
	);
	assert.throws(() => normalizeMetaInsight({ ...insight, clicks: "1.3" }));
	assert.throws(() => normalizeMetaInsight({ ...insight, spend: "NaN" }));
	assert.throws(() =>
		normalizeMetaInsight({ ...insight, account_currency: "ZZZ" }),
	);
});

test("Meta reads every Insights page, constrains the reporting period and sends credentials only to the original Graph edge", async (t) => {
	useConfig(t);
	const visits = [];
	t.mock.method(globalThis, "fetch", async (input, init) => {
		const url = new URL(input);
		assert.equal(url.hostname, "graph.facebook.com");
		assert.match(url.pathname, /\/act_122\/insights$/);
		assert.equal(url.searchParams.get("level"), "campaign");
		assert.equal(url.searchParams.get("time_increment"), "1");
		assert.equal(
			new Headers(init.headers).get("Authorization"),
			"Bearer demo-token",
		);
		const range = JSON.parse(url.searchParams.get("time_range"));
		visits.push([range, url.searchParams.get("after")]);
		const data = [{ ...insight, date_start: range.since }];
		return Response.json(
			visits.length === 1
				? {
						data,
						paging: {
							next: "https://unrelated.invalid/",
							cursors: { after: "opaque" },
						},
					}
				: { data },
		);
	});
	const rows = [];
	for await (const part of meta.fetchData(account, tokens, {
		since: "2026-11-01T10:10:00Z",
		until: "2026-11-08T12:00:00Z",
		initial: true,
	})) {
		rows.push(...part);
	}
	assert.equal(rows.length, 3);
	assert.deepEqual(visits, [
		[{ since: "2026-11-01", until: "2026-11-07" }, null],
		[{ since: "2026-11-01", until: "2026-11-07" }, "opaque"],
		[{ since: "2026-11-08", until: "2026-11-08" }, null],
	]);
});

test("Meta redeems a code, exchanges for a long-lived token and lists the user's available ad accounts", async (t) => {
	useConfig(t);
	const url = new URL(meta.getAuthUrl({ state: "public-state" }));
	assert.equal(url.searchParams.get("state"), "public-state");
	assert.equal(url.searchParams.get("scope"), "ads_read");
	let exchanges = 0;
	t.mock.method(globalThis, "fetch", async (input, init) => {
		const path = new URL(input).pathname;
		if (path.endsWith("/oauth/access_token")) {
			assert.equal(init.method, "POST");
			if (++exchanges === 1) {
				assert.equal(init.body.get("code"), "public-code");
				return Response.json({ access_token: "short-lived" });
			}
			assert.equal(init.body.get("fb_exchange_token"), "short-lived");
			return Response.json({
				access_token: "long-lived",
				expires_in: 5184000,
			});
		}
		assert.equal(
			new Headers(init.headers).get("Authorization"),
			"Bearer long-lived",
		);
		if (path.endsWith("/permissions")) {
			return Response.json({
				data: [{ permission: "ads_read", status: "granted" }],
			});
		}
		assert.match(path, /\/me\/adaccounts$/);
		return Response.json({
			data: [account, { id: "act_234", name: "Uptown" }],
		});
	});
	const result = await meta.handleCallback(
		new URLSearchParams({ code: "public-code" }),
		{ state: "public-state" },
	);
	assert.deepEqual(result.accounts, [
		account,
		{ id: "act_234", name: "Uptown" },
	]);
	assert.equal(result.tokens.accessToken, "long-lived");
	assert.ok(result.tokens.expiresAt > new Date());
	assert.deepEqual(result.tokens.scopes, ["ads_read"]);
});

test("revoked Meta access and expired long-lived tokens require reconnection", async (t) => {
	useConfig(t);
	t.mock.method(globalThis, "fetch", async () =>
		Response.json({ error: { code: 190 } }, { status: 400 }),
	);
	await assert.rejects(
		meta
			.fetchData(account, tokens, {
				since: "2026-11-01",
				until: "2026-11-01",
				initial: false,
			})
			.next(),
		{ code: "needs_reconnect" },
	);
	await assert.rejects(meta.refreshToken(account, tokens), {
		code: "needs_reconnect",
	});
});

test("a declined ads_read grant stops before querying ad accounts", async (t) => {
	useConfig(t);
	t.mock.method(globalThis, "fetch", async (url) => {
		if (new URL(url).pathname.endsWith("/oauth/access_token")) {
			return Response.json({ access_token: "mocked" });
		}
		assert.match(new URL(url).pathname, /\/me\/permissions$/);
		return Response.json({
			data: [{ permission: "ads_read", status: "declined" }],
		});
	});
	await assert.rejects(
		meta.handleCallback(new URLSearchParams({ code: "valid-code" }), {
			state: "state",
		}),
		{ code: "needs_reconnect" },
	);
});
