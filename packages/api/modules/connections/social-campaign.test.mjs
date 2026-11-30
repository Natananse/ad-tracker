import assert from "node:assert/strict";
import test from "node:test";
import { providerSetup } from "./setup.ts";
import {
	campaignChannel,
	createTrackingLink,
	socialSources,
} from "./social-campaign.ts";

test("shared links replace the three campaign tags and preserve other parameters and fragments", () => {
	const destination =
		"https://shop.example/products/widget?variant=42&color=green&color=blue&utm_source=old&utm_medium=cpc&utm_campaign=a&utm_campaign=b#reviews";
	const link = new URL(
		createTrackingLink(destination, "LinkedIn", " December launch "),
	);
	assert.equal(
		link.origin + link.pathname,
		"https://shop.example/products/widget",
	);
	assert.deepEqual(
		[...link.searchParams],
		[
			["variant", "42"],
			["color", "green"],
			["color", "blue"],
			["utm_source", "linkedin"],
			["utm_medium", "organic_social"],
			["utm_campaign", "december-launch"],
		],
	);
	assert.equal(link.hash, "#reviews");
	for (const key of Object.keys(socialSources)) {
		assert.equal(
			new URL(
				createTrackingLink(destination, key, " launch "),
			).searchParams.get("utm_source"),
			key,
		);
	}
	const localized = new URL(
		createTrackingLink(destination, "My community", "ሱቅ 2026"),
	);
	assert.equal(localized.searchParams.get("utm_campaign"), "ሱቅ-2026");
	assert.equal(localized.searchParams.get("utm_source"), "my-community");
});

test("tracking link validation rejects unsupported destinations and empty or long tags", () => {
	for (const invalid of [
		"broken",
		"//shop.example",
		"javascript:alert(1)",
		"data:text/plain,foo",
		"https://user:pass@shop.example",
	]) {
		assert.throws(() => createTrackingLink(invalid, "LinkedIn", "Launch"));
	}
	for (const [source, campaign] of [
		["", "x"],
		["x", "-"],
		["x".repeat(81), "launch"],
		["x", "a".repeat(201)],
	]) {
		assert.throws(() =>
			createTrackingLink("https://store.example", source, campaign),
		);
	}
});

test("organic and paid tags retain separate channels across platforms and custom sources", () => {
	for (const [source, name] of Object.entries(socialSources)) {
		assert.deepEqual(campaignChannel(source, "organic_social"), {
			channel: `${name} (organic social)`,
			organic: true,
		});
	}
	for (const [source, label] of [
		["linkedin", "LinkedIn Ads"],
		["tiktok", "TikTok Ads"],
		["google", "Google Ads"],
		["ig", "Meta Ads"],
	]) {
		assert.equal(campaignChannel(source, "cpc").channel, label);
	}
	assert.equal(campaignChannel("linkedin").channel, "linkedin");
	assert.notEqual(
		campaignChannel("LinkedIn Ads", "email").channel,
		"LinkedIn Ads",
	);
	assert.equal(
		campaignChannel("custom-source", "organic_social").channel,
		"custom-source (organic social)",
	);
});

test("a missing credential or pending provider review leaves the link builder available", (t) => {
	const setup = {
		requiredEnv: ["TEST_SOCIAL_CLIENT_ID"],
		reviewEnv: "TEST_SOCIAL_REVIEW",
		access: "Requires advertiser access.",
	};
	const names = [
		...setup.requiredEnv,
		setup.reviewEnv,
		"CONNECTIONS_ENCRYPTION_KEY",
	];
	const previous = names.map((key) => process.env[key]);
	t.after(() =>
		names.forEach((key, i) => {
			if (previous[i] === undefined) {
				delete process.env[key];
			} else {
				process.env[key] = previous[i];
			}
		}),
	);
	for (const key of names) {
		delete process.env[key];
	}
	assert.deepEqual(providerSetup({ setup }).missing, [
		"TEST_SOCIAL_CLIENT_ID",
		"CONNECTIONS_ENCRYPTION_KEY",
	]);
	process.env.CONNECTIONS_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString(
		"base64",
	);
	process.env.TEST_SOCIAL_CLIENT_ID = "fixture";
	process.env.TEST_SOCIAL_REVIEW = "pending";
	assert.deepEqual(providerSetup({ setup }), {
		available: false,
		message: "Platform approval pending.",
		missing: [],
	});
	assert.equal(
		createTrackingLink(
			"https://shop.example/product",
			"linkedin",
			"December launch",
		),
		"https://shop.example/product?utm_source=linkedin&utm_medium=organic_social&utm_campaign=december-launch",
	);
	delete process.env.TEST_SOCIAL_REVIEW;
	assert.deepEqual(providerSetup({ setup }), {
		available: true,
		message: setup.access,
		missing: [],
	});
});
