import assert from "node:assert/strict";
import test from "node:test";
import {
	currencyMetrics,
	dashboardPeriod,
	dashboardSourceAvailability,
} from "./metrics.ts";

const today = new Date("2026-12-01T00:05:00+03:00");
const row = {
	date: "2026-11-24",
	channel: "Meta",
	campaign: "Winter",
	currency: "USD",
	sales: 1000,
	refunds: 200,
	spend: 150,
	costs: 250,
	orders: 2,
};

test("zero recorded sales require a synced order source, independent of ad spend", () => {
	const lastSyncedAt = "2026-11-30T10:00:00.000Z";
	const ads = { kind: "ads", lastSyncedAt };
	const orders = { kind: "orders", lastSyncedAt };
	const pending = { kind: "orders", lastSyncedAt: null };
	const availability = (accounts) =>
		dashboardSourceAvailability("connected", accounts);
	assert.deepEqual(availability([ads]), {
		hasOrderData: false,
		hasSpendData: true,
	});
	assert.deepEqual(availability([ads, orders, pending]), {
		hasOrderData: false,
		hasSpendData: true,
	});
	assert.deepEqual(availability([orders]), {
		hasOrderData: true,
		hasSpendData: false,
	});
	assert.deepEqual(availability([ads, orders]), {
		hasOrderData: true,
		hasSpendData: true,
	});
	assert.deepEqual(dashboardSourceAvailability("import", []), {
		hasOrderData: true,
		hasSpendData: true,
	});
	const [usd] = currencyMetrics(
		[{ ...row, sales: 0, refunds: 0, costs: 0, orders: 0 }],
		"all",
	);
	assert.equal(usd.summary.netRevenue, 0);
	assert.equal(usd.summary.contribution, -row.spend);
});

test("rolling windows include both UTC boundaries and keep each currency separate", () => {
	const rows = [
		{ ...row, date: "2026-11-23" },
		row,
		{
			...row,
			date: "2026-11-30",
			campaign: "Launch",
			sales: 2000,
			spend: null,
		},
		{ ...row, date: "2026-12-01" },
		{ ...row, date: "2026-10-04", currency: "EUR" },
	];
	const [eur, usd] = currencyMetrics(rows, "7d", { today });
	assert.equal(eur.currency, "EUR");
	assert.deepEqual(eur.campaigns, []);
	assert.equal(usd.summary.netRevenue, 2600);
	assert.equal(usd.summary.contribution, null);
	assert.deepEqual(
		usd.campaigns.map((campaign) => campaign.campaign),
		["Launch", "Winter"],
	);
	assert.deepEqual(
		usd.trend.map((day) => day.date),
		["2026-11-24", "2026-11-30"],
	);
	assert.equal(dashboardPeriod("30d"), "30d");
	assert.equal(dashboardPeriod("constructor"), "all");
	assert.equal(currencyMetrics(rows, "all")[1].summary.netRevenue, 4200);
});

test("connected coverage counts attributed and unattributed orders with complete counts", () => {
	const untagged = {
		...row,
		channel: "Unattributed",
		campaign: "Unattributed",
		orders: 1,
	};
	const rows = [row, untagged, { ...untagged, date: "2026-11-23" }];
	const options = { today, orderData: "connected" };
	assert.deepEqual(currencyMetrics(rows, "7d", options)[0].coverage, {
		totalOrders: 3,
		unmatchedOrders: 1,
	});
	assert.equal(
		currencyMetrics([...rows, { ...row, orders: null }], "7d", options)[0]
			.coverage,
		null,
	);
	assert.equal(currencyMetrics(rows, "7d", { today })[0].coverage, null);
});

test("JSON imports calculate coverage from dated click evidence", () => {
	const orderData = {
		currency: "USD",
		evidence: [
			{ date: "2026-11-23", clickId: null },
			{ date: "2026-11-24", clickId: null },
			{ date: "2026-11-30", clickId: "paid-click" },
			{ date: "2026-12-01", clickId: "later-click" },
		],
	};
	const [eur, usd] = currencyMetrics(
		[row, { ...row, currency: "EUR" }],
		"7d",
		{ today, orderData },
	);
	assert.equal(eur.coverage, null);
	assert.deepEqual(usd.coverage, { totalOrders: 2, unmatchedOrders: 1 });
});
