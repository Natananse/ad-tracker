import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { seal, tokenContext, unseal } from "./crypto.ts";

test("credentials are randomized and bound to the workspace, account and token kind", (t) => {
	const original = process.env.CONNECTIONS_ENCRYPTION_KEY;
	t.after(() => {
		if (original === undefined) {
			delete process.env.CONNECTIONS_ENCRYPTION_KEY;
		} else {
			process.env.CONNECTIONS_ENCRYPTION_KEY = original;
		}
	});
	process.env.CONNECTIONS_ENCRYPTION_KEY = randomBytes(32).toString("base64");
	const context = tokenContext("org:a", "meta", "act_123", "access");
	const token = "mock access credential";
	const encrypted = seal(token, context);
	assert.notEqual(encrypted, seal(token, context));
	assert.ok(!encrypted.includes(token));
	assert.equal(unseal(encrypted, context), token);
	for (const different of [
		tokenContext("user:a", "meta", "act_123", "access"),
		tokenContext("org:a", "shopify", "act_123", "access"),
		tokenContext("org:a", "meta", "act_456", "access"),
		tokenContext("org:a", "meta", "act_123", "refresh"),
	]) {
		assert.throws(() => unseal(encrypted, different));
	}

	const fields = encrypted.split(".");
	const bytes = Buffer.from(fields[2], "base64url");
	bytes[0] ^= 1;
	fields[2] = bytes.toString("base64url");
	assert.throws(() => unseal(fields.join("."), context));
	assert.throws(() => unseal("v1.bad.cipher.bad", context));
	process.env.CONNECTIONS_ENCRYPTION_KEY = randomBytes(32).toString("base64");
	assert.throws(() => unseal(encrypted, context));
	process.env.CONNECTIONS_ENCRYPTION_KEY = "invalid";
	assert.throws(() => seal(token, context));
});
