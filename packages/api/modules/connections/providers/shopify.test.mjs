import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import { connectedReport } from "../report.ts";
import { createTrackingLink } from "../social-campaign.ts";
import {
	normalizeShopDomain,
	shopify,
	verifyShopifyWebhook,
} from "./shopify.ts";

const shop = "test-store.myshopify.com";
const ctx = { shop, state: "temporary-state" };
const account = { id: shop, name: "Test Store" };
const tokens = {
	accessToken: "access-fixture",
	scopes: ["read_orders", "read_products"],
};
const range = {
	since: "2026-11-27T00:00:00Z",
	until: "2026-11-30T00:00:00Z",
	initial: false,
};
const secret = "synthetic-test-secret";
function config(t) {
	for (const [key, value] of Object.entries({
		SHOPIFY_CLIENT_SECRET: secret,
		SHOPIFY_CLIENT_ID: "client-id",
		SHOPIFY_READ_ALL_ORDERS: "false",
		SHOPIFY_REDIRECT_URI:
			"http://localhost:3000/api/connections/shopify/callback",
	})) {
		const prev = process.env[key];
		process.env[key] = value;
		t.after(() => {
			if (prev === undefined) {
				delete process.env[key];
			} else {
				process.env[key] = prev;
			}
		});
	}
}
const page = (nodes, cursor = null) => ({
	nodes,
	pageInfo: { hasNextPage: Boolean(cursor), endCursor: cursor },
});
const amount = (amount) => ({ amount, currencyCode: "USD" });
const bag = (value) => ({ shopMoney: amount(value) });
const line = (qty, cost, tax) => ({
	quantity: qty,
	isGiftCard: false,
	taxLines: [{ priceSet: bag(tax) }],
	variant: {
		inventoryItem: { unitCost: cost === null ? null : amount(cost) },
	},
});
const order = {
	id: "gid://shopify/Order/123",
	test: false,
	currencyCode: "USD",
	taxesIncluded: true,
	processedAt: "2026-10-18T10:00:00Z",
	displayFinancialStatus: "PARTIALLY_REFUNDED",
	transactions: [
		{
			kind: "SALE",
			status: "SUCCESS",
			processedAt: "2026-10-19T20:00:00-05:00",
		},
	],
	customerJourneySummary: {
		firstVisit: null,
		lastVisit: {
			landingPage:
				"https://example.com/?utm_campaign=Autumn&utm_source=ig&utm_id=12345",
			utmParameters: null,
		},
	},
	subtotalPriceSet: bag("132.00"),
	extraCosts: {
		type: "money",
		value: JSON.stringify({ amount: "0.00", currency_code: "USD" }),
	},
	lineItems: page([line(2, "12.52", "8.00")], "next-line"),
	refunds: [{ id: "gid://shopify/Refund/456" }],
};
const refundLine = (value, tax) => ({
	subtotalSet: bag(value),
	totalTaxSet: bag(tax),
	lineItem: { isGiftCard: false },
});
async function rows(inputRange = range) {
	const result = [];
	for await (const batch of shopify.fetchData(account, tokens, inputRange)) {
		result.push(...batch);
	}
	return result;
}
test("only permanent single-label shop domains can be used for OAuth or token requests", () => {
	assert.equal(normalizeShopDomain(" TEST-store.myshopify.com "), shop);
	for (const bad of [
		"store.myshopify.com.example.org",
		"a.b.myshopify.com",
		"127.0.0.1",
		"x.myshopify.com:8443",
		"x.myshopify.com/path",
		"x@a.myshopify.com",
		"-x.myshopify.com",
		"x_.myshopify.com",
	]) {
		assert.throws(() => normalizeShopDomain(bad));
	}
});
test("callback checks HMAC, state and shop before exchanging a code; refresh rotates the pair", async (t) => {
	config(t);
	const url = new URL(shopify.getAuthUrl(ctx));
	assert.equal(url.origin, `https://${shop}`);
	assert.equal(url.searchParams.get("scope"), "read_orders,read_products");
	assert.equal(url.searchParams.get("state"), ctx.state);
	const p = new URLSearchParams({
		code: "code",
		shop,
		state: ctx.state,
		timestamp: "1777777777",
	});
	const canonical = [...p]
		.map(([k, v]) => `${k}=${v}`)
		.sort()
		.join("&");
	p.set("hmac", createHmac("sha256", secret).update(canonical).digest("hex"));
	const exchanges = [];
	t.mock.method(globalThis, "fetch", async (endpoint, init) => {
		assert.equal(new URL(endpoint).hostname, shop);
		if (String(endpoint).endsWith("graphql.json")) {
			return Response.json({
				data: { shop: { name: "Test Store", myshopifyDomain: shop } },
			});
		}
		exchanges.push(Object.fromEntries(new URLSearchParams(init.body)));
		return Response.json({
			access_token: "access-fixture",
			refresh_token: "refresh-fixture",
			expires_in: 3600,
			scope: "read_orders,read_products",
		});
	});
	const bad = new URLSearchParams(p);
	bad.set("code", "other");
	await assert.rejects(shopify.handleCallback(bad, ctx));
	await assert.rejects(
		shopify.handleCallback(p, { ...ctx, shop: "different.myshopify.com" }),
	);
	await assert.rejects(
		shopify.handleCallback(p, { ...ctx, state: "different-state" }),
	);
	const duplicate = new URLSearchParams(p);
	duplicate.append("state", ctx.state);
	await assert.rejects(shopify.handleCallback(duplicate, ctx));
	assert.equal(exchanges.length, 0);
	const result = await shopify.handleCallback(p, ctx);
	assert.deepEqual(result.accounts, [account]);
	assert.equal(exchanges[0].expiring, "1");
	const next = await shopify.refreshToken(account, result.tokens);
	assert.equal(next.refreshToken, "refresh-fixture");
	assert.equal(exchanges[1].grant_type, "refresh_token");
});
test("webhook signatures cover the raw bytes", (t) => {
	config(t);
	const body = Buffer.from('{"id":123}\n');
	const sig = createHmac("sha256", secret).update(body).digest("base64");
	assert.equal(verifyShopifyWebhook(body, sig), true);
	assert.equal(verifyShopifyWebhook(body.subarray(0, -1), sig), false);
	assert.equal(verifyShopifyWebhook(body, ""), false);
});
test("signed order and refund notifications request account reconciliation", async (t) => {
	config(t);
	const body = '{"id":1}\n';
	const signature = createHmac("sha256", secret)
		.update(body)
		.digest("base64");
	const receive = (topic, signed = signature, payload = body) =>
		shopify.receiveWebhook(
			new Request("http://localhost/webhook", {
				method: "POST",
				headers: {
					"x-shopify-shop-domain": shop,
					"x-shopify-hmac-sha256": signed,
					"x-shopify-topic": topic,
				},
				body: payload,
			}),
		);
	assert.deepEqual(await receive("orders/create"), {
		externalAccountId: shop,
	});
	assert.deepEqual(await receive("refunds/create"), {
		externalAccountId: shop,
	});
	assert.equal(
		(await receive("orders/create", signature, body.trim())).status,
		401,
	);
	assert.equal((await receive("products/create")).status, 204);
	assert.equal(
		(
			await receive(
				"orders/create",
				signature,
				"x".repeat(4 * 1024 * 1024 + 1),
			)
		).status,
		413,
	);
});
test("normalized facts restate old refunds, paginate orders/items/refunds, and preserve original payment date", async (t) => {
	const calls = [];
	t.mock.method(globalThis, "fetch", async (_, init) => {
		const { query, variables } = JSON.parse(init.body);
		calls.push(variables);
		if (query.includes("ReportOrderLines")) {
			return Response.json({
				data: { order: { lineItems: page([line(1, "5", "4")]) } },
			});
		}
		if (query.includes("ReportRefundLines")) {
			return Response.json({
				data: {
					node: {
						refundLineItems: variables.after
							? page([refundLine("11", "1")])
							: page([refundLine("22", "2")], "next-refund"),
					},
				},
			});
		}
		assert.match(variables.search, /updated_at:/);
		return Response.json({
			data: {
				orders: variables.after
					? page([])
					: page([order], "next-order"),
			},
		});
	});
	assert.deepEqual(await rows(), [
		{
			key: order.id,
			date: "2026-10-20",
			currency: "USD",
			channel: "Meta Ads",
			campaign: "Autumn",
			campaignId: "12345",
			sales: 12000,
			refunds: 3000,
			spend: null,
			costs: 3004,
			orders: 1,
			clicks: 0,
		},
	]);
	assert.equal(calls.length, 5);
	const backfill = await rows({
		...range,
		initial: true,
		backfillSince: "2026-09-01T00:00:00Z",
	});
	assert.equal(backfill.length, 1);
	assert.equal((await rows({ ...range, initial: true })).length, 0);
});
test("missing variable costs and attribution stay unknown; incremental unpaid orders clear earlier facts", async (t) => {
	const paid = {
		...order,
		taxesIncluded: false,
		extraCosts: null,
		customerJourneySummary: null,
		refunds: [],
	};
	t.mock.method(globalThis, "fetch", async () =>
		Response.json({
			data: {
				orders: page([
					paid,
					{
						...paid,
						id: "gid://shopify/Order/2",
						displayFinancialStatus: "VOIDED",
					},
				]),
			},
		}),
	);
	const [sale, voided] = await rows();
	assert.deepEqual(
		[sale.campaign, sale.channel, sale.costs, sale.refunds],
		["Unattributed", "Unattributed", null, 0],
	);
	assert.equal(voided.orders, 0);
	assert.equal(voided.sales, 0);
});
test("permission failures ask the workspace to reconnect", async (t) => {
	t.mock.method(globalThis, "fetch", async () =>
		Response.json({ errors: [{ extensions: { code: "ACCESS_DENIED" } }] }),
	);
	await assert.rejects(rows(), (e) => e.code === "needs_reconnect");
});

test("catalog currency changes preserve historical revenue and leave costs unknown", async (t) => {
	const item = line(1, "5.00", "0.00");
	item.variant.inventoryItem.unitCost.currencyCode = "CAD";
	t.mock.method(globalThis, "fetch", async () =>
		Response.json({
			data: {
				orders: page([
					{ ...order, refunds: [], lineItems: page([item]) },
				]),
			},
		}),
	);
	const [sale] = await rows();
	assert.equal(sale.currency, "USD");
	assert.equal(sale.sales, 13200);
	assert.equal(sale.costs, null);
});

test("Shopify's captured visit separates organic orders from same-name LinkedIn ads and untagged sales", async (t) => {
	const link = createTrackingLink(
		"https://shop.example/products/new?variant=42&utm_id=701#reviews",
		"linkedin",
		"December launch",
	);
	const visits = [
		{ landingPage: link, utmParameters: null },
		{
			landingPage: null,
			utmParameters: {
				source: "linkedin",
				medium: "paid_social",
				campaign: "december-launch",
			},
		},
		{
			landingPage: "https://shop.example/products/new",
			utmParameters: null,
		},
		{
			landingPage: null,
			utmParameters: {
				source: "linkedin",
				medium: "organic_social",
				campaign: "701",
			},
		},
	];
	t.mock.method(globalThis, "fetch", async (_, init) => {
		assert.match(
			JSON.parse(init.body).query,
			/utmParameters \{ source medium campaign \}/,
		);
		return Response.json({
			data: {
				orders: page(
					visits.map((visit, i) => ({
						...order,
						id: `gid://shopify/Order/${i}`,
						taxesIncluded: false,
						refunds: [],
						extraCosts: null,
						lineItems: page([line(1, null, "0")]),
						customerJourneySummary: {
							lastVisit: visit,
							firstVisit: null,
						},
					})),
				),
			},
		});
	});
	const facts = (await rows()).map((row) => ({ ...row, kind: "orders" }));
	assert.equal(facts[0].campaignId, undefined);
	assert.equal(facts[3].campaignId, undefined);
	const store = connectedReport(facts);
	assert.equal(
		store.reduce((n, r) => n + r.orders, 0),
		4,
	);
	assert.ok(
		store.every((r) => r.spend === null && r.costs === null && !r.adClicks),
	);
	const joined = connectedReport([
		...facts,
		{
			...facts[0],
			kind: "ads",
			campaignId: "701",
			channel: "LinkedIn Ads",
			campaign: "december-launch",
			costs: 0,
			orders: 0,
			sales: 0,
			spend: 0,
			clicks: 0,
			clickLabel: "LinkedIn chargeable clicks",
		},
	]);
	const paid = joined.find((r) => r.channel === "LinkedIn Ads");
	assert.deepEqual(
		[
			paid.orders,
			paid.sales,
			paid.spend,
			paid.platformCampaignId,
			paid.adClicks,
		],
		[1, 13200, 0, "701", { label: "LinkedIn chargeable clicks", count: 0 }],
	);
	const organic = joined.filter(
		(r) => r.channel === "LinkedIn (organic social)",
	);
	assert.deepEqual(organic.map((r) => r.campaign).sort(), [
		"701",
		"december-launch",
	]);
	assert.ok(
		organic.every(
			(r) =>
				r.orders === 1 &&
				r.spend === null &&
				!r.platformCampaignId &&
				!r.adClicks,
		),
	);
	assert.equal(joined.find((r) => r.channel === "Unattributed").orders, 1);
});
