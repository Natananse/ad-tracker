import assert from "node:assert/strict";
import { test } from "node:test";
import {
	newState,
	stateId,
	stateIsUsable,
	stateMatchesCookie,
} from "./state.ts";

test("the callback nonce must match the initiating cookie and session", () => {
	const nonce = newState();
	assert.equal(stateMatchesCookie(nonce, nonce), true);
	assert.equal(stateMatchesCookie(nonce, newState()), false);
	assert.equal(stateMatchesCookie(null, nonce), false);
	assert.equal(stateMatchesCookie("x", "x"), false);
	assert.equal(stateMatchesCookie(nonce, undefined), false);
	assert.notEqual(stateId(nonce, "s1"), stateId(nonce, "s2"));
	assert.notEqual(stateId(nonce, "s1"), nonce);
});

test("only the issuing user and provider may redeem a live, unused grant", () => {
	const now = new Date("2030-01-01T10:00:00Z");
	const record = {
		userId: "owner",
		provider: "meta",
		expiresAt: new Date("2030-01-01T10:05:00Z"),
		consumedAt: null,
	};
	assert.equal(stateIsUsable(record, "owner", "meta", now), true);
	assert.equal(stateIsUsable(null, "owner", "meta", now), false);
	assert.equal(stateIsUsable(record, "other", "meta", now), false);
	assert.equal(stateIsUsable(record, "owner", "shopify", now), false);
	assert.equal(
		stateIsUsable(record, "owner", "meta", record.expiresAt),
		false,
	);
	assert.equal(
		stateIsUsable({ ...record, consumedAt: now }, "owner", "meta", now),
		false,
	);
});
