import assert from "node:assert/strict";
import test from "node:test";
import { minorUnits } from "./money.ts";
import { connectedReport } from "./report.ts";

const base = {
	date: "2026-11-25",
	currency: "USD",
	channel: "Meta Ads",
	campaign: "Winter",
	costs: 0,
	clicks: 0,
	orders: 0,
	spend: null,
	sales: 0,
	refunds: 0,
};
const ad = (id, name = "Winter", spend = 1600) => ({
	...base,
	kind: "ads",
	campaignId: id,
	campaign: name,
	spend,
	clicks: 100,
});
const order = (overrides = {}) => ({
	...base,
	kind: "orders",
	sales: 5000,
	refunds: 800,
	orders: 1,
	costs: null,
	...overrides,
});

test("joins IDs and unambiguous UTMs, preserves unknown costs and separates currencies", () => {
	const rows = connectedReport([
		ad("101"),
		order({ campaign: "101" }),
		order({ campaign: "WINTER", costs: 200 }),
		order({ currency: "EUR" }),
	]);
	const usd = rows.find((row) => row.currency === "USD");
	assert.deepEqual(usd, {
		date: base.date,
		currency: "USD",
		channel: "Meta Ads",
		campaign: "Winter",
		sales: 10000,
		refunds: 1600,
		orders: 2,
		costs: null,
		spend: 1600,
		platformCampaignId: "101",
		adClicks: { label: "Platform-reported ad clicks", count: 100 },
	});
	assert.equal(rows.find((row) => row.currency === "EUR").spend, null);
	assert.equal(Object.hasOwn(usd, "clicks"), false);
});

test("separate same-name campaigns and leave ambiguous or conflicting evidence unattributed", () => {
	const rows = connectedReport([
		ad("101"),
		ad("102"),
		order(),
		order({ campaignId: "101" }),
		order({ campaignId: "not-an-ad" }),
	]);
	assert.equal(
		rows.find((row) => row.campaign === "Winter [101]").sales,
		5000,
	);
	assert.equal(rows.find((row) => row.campaign === "Winter [102]").sales, 0);
	assert.equal(rows.find((row) => row.campaign === "Unattributed").orders, 2);
});

test("joins an old name after a campaign is renamed and leaves spend unknown for Shopify-only reports", () => {
	const rows = connectedReport([
		ad("101", "Old"),
		{ ...ad("101", "New"), date: "2026-11-26" },
		order({ campaign: "Old" }),
	]);
	assert.equal(rows.find((row) => row.date === base.date).campaign, "New");
	assert.equal(connectedReport([order()])[0].spend, null);
});

test("money uses currency-specific exact rounding", () => {
	assert.equal(minorUnits("1.005", "USD"), 101);
	assert.equal(minorUnits("100.5", "JPY"), 101);
	assert.equal(minorUnits("0.1235", "KWD"), 124);
	assert.throws(() => minorUnits("9007199254740993", "USD"));
});

test("ad spend alone supplies no store costs, while a measured zero survives the join", () => {
	const ads = ad("101", "Winter", 0);
	assert.equal(connectedReport([ads])[0].costs, null);
	assert.equal(connectedReport([ads])[0].spend, 0);
	assert.equal(connectedReport([ads, order({ costs: 0 })])[0].costs, 0);
	assert.equal(connectedReport([ads, order({ costs: null })])[0].costs, null);
});
