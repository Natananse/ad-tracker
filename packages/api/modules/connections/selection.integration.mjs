import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import test from "node:test";

const databaseUrl = process.env.CONNECTIONS_TEST_DATABASE_URL;
const origin = "https://selection.example.invalid";
const selectedId = "98765";
const ids = ["12345", selectedId];
const accessToken = "disposable-provider-token";

function cookieFrom(response, name) {
	const cookie = response.headers
		.getSetCookie()
		.find((value) => value.startsWith(`${name}=`));
	assert.ok(cookie, `Expected a signed ${name} cookie`);
	return cookie.split(";")[0];
}

// Exercise the real provider adapter with HTTP fixtures, including its selected-account reporting probe.
function providerResponse(provider, url, init, proof) {
	if (provider === "linkedin") {
		switch (url.origin + url.pathname) {
			case "https://www.linkedin.com/oauth/v2/accessToken":
				return Response.json({
					access_token: accessToken,
					scope: "r_ads r_ads_reporting",
					expires_in: 3600,
				});
			case "https://api.linkedin.com/rest/adAccounts":
				return Response.json({
					elements: ids.map((id) => ({ id, name: `Account ${id}` })),
				});
			case "https://api.linkedin.com/rest/adAnalytics":
				assert.equal(
					new Headers(init.headers).get("Authorization"),
					`Bearer ${accessToken}`,
				);
				assert.equal(
					url.searchParams.get("accounts"),
					`List(urn:li:sponsoredAccount:${selectedId})`,
				);
				return proof()
					? Response.json({ elements: [] })
					: Response.json({ status: 403 }, { status: 403 });
		}
	} else {
		switch (url.origin + url.pathname) {
			case "https://business-api.tiktok.com/open_api/v2.0/oauth2/access_token/":
				return Response.json({
					code: 0,
					data: {
						access_token: accessToken,
						scope: [44],
						advertiser_ids: ids,
					},
				});
			case "https://business-api.tiktok.com/open_api/v2.0/report/integrated/get/":
				assert.equal(
					new Headers(init.headers).get("Access-Token"),
					accessToken,
				);
				assert.deepEqual(JSON.parse(init.body).advertiser_ids, [
					selectedId,
				]);
				return proof()
					? Response.json({
							code: 0,
							data: {
								list: [],
								page_info: {
									page: 1,
									total_page: 0,
									total_number: 0,
								},
							},
						})
					: Response.json(
							{
								code: 40105,
								message: "Fixture reporting permission denied",
							},
							{ status: 403 },
						);
		}
	}
	assert.fail(
		`Unexpected ${provider} fixture request to ${url.origin}${url.pathname}`,
	);
}

test("multi-account OAuth saves only a successfully verified selection", {
	skip: !databaseUrl,
}, async (t) => {
	Object.assign(process.env, {
		DATABASE_URL: databaseUrl,
		DIRECT_URL: databaseUrl,
		NEXT_PUBLIC_SITE_URL: origin,
		BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
		CONNECTIONS_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
		LINKEDIN_CLIENT_ID: "fixture",
		LINKEDIN_CLIENT_SECRET: "fixture",
		LINKEDIN_REDIRECT_URI: `${origin}/api/connections/linkedin/callback`,
		TIKTOK_APP_ID: "fixture",
		TIKTOK_APP_SECRET: "fixture",
		TIKTOK_REDIRECT_URI: `${origin}/api/connections/tiktok-ads/callback`,
	});
	delete process.env.LINKEDIN_ADS_APPROVAL_STATUS;
	delete process.env.TIKTOK_ADS_APPROVAL_STATUS;
	const require = createRequire(import.meta.url);
	const { db } = require("@repo/database");
	const { auth } = require("@repo/auth");
	const { connectionRoutes } = require("./routes.ts");
	const { tokenContext, unseal } = require("./crypto.ts");
	const userId = randomUUID();
	const sessionId = randomUUID();
	t.after(async () => {
		try {
			await db.connectionAuthorization.deleteMany({ where: { userId } });
			await db.user.deleteMany({ where: { id: userId } });
		} finally {
			await db.$disconnect();
		}
	});
	await db.user.create({
		data: {
			id: userId,
			name: "Selection test",
			email: `${userId}@example.invalid`,
			emailVerified: true,
			createdAt: new Date(),
			updatedAt: new Date(),
		},
	});
	t.mock.method(auth.api, "getSession", async () => ({
		user: { id: userId },
		session: { id: sessionId },
	}));
	for (const provider of ["tiktok-ads", "linkedin"]) {
		await t.test(provider, async (subtest) => {
			let approved = false;
			let probes = 0;
			let scheduled = 0;
			subtest.mock.method(globalThis, "fetch", (input, init) =>
				providerResponse(provider, new URL(input), init, () => {
					probes++;
					return approved;
				}),
			);
			const request = (path, init) =>
				connectionRoutes.request(origin + path, init, {
					after: () => {
						scheduled++;
					},
				});
			const where = { userId, provider };
			const start = await request(`/${provider}/connect`);
			assert.equal(start.status, 302);
			const state = new URL(
				start.headers.get("location"),
			).searchParams.get("state");
			assert.ok(state);
			const params = new URLSearchParams({
				state,
				[provider === "linkedin" ? "code" : "auth_code"]:
					"auth-fixture",
			});
			const callback = await request(`/${provider}/callback?${params}`, {
				headers: {
					cookie: cookieFrom(start, `connection-state-${provider}`),
				},
			});
			assert.equal(callback.status, 303);
			assert.equal(
				new URL(
					callback.headers.get("location"),
					origin,
				).searchParams.get("connection"),
				"choose_account",
			);
			const pick = cookieFrom(callback, "connection-pick");
			assert.equal(await db.connection.count({ where }), 0);
			assert.equal(scheduled, 0);
			const select = () =>
				request(`/${provider}/select`, {
					method: "POST",
					headers: {
						origin,
						cookie: pick,
						"content-type": "application/json",
					},
					body: JSON.stringify({ accountId: selectedId }),
				});
			const denied = await select();
			assert.equal(denied.status, 422);
			assert.equal(probes, 1);
			assert.equal(await db.connection.count({ where }), 0);
			assert.equal(scheduled, 0);
			const pending = await (
				await request("/", { headers: { cookie: pick } })
			).json();
			assert.equal(pending.pendingProvider, provider);
			assert.deepEqual(
				pending.pendingAccounts.map((a) => a.id),
				ids,
			);

			approved = true;
			const accepted = await select();
			assert.equal(accepted.status, 200);
			assert.deepEqual(await accepted.json(), { ok: true });
			assert.equal(probes, 2);
			assert.equal(scheduled, 1);
			const saved = await db.connection.findMany({ where });
			assert.equal(saved.length, 1);
			assert.equal(saved[0].externalAccountId, selectedId);
			assert.equal(
				unseal(
					saved[0].encryptedAccessToken,
					tokenContext(
						`user:${userId}`,
						provider,
						selectedId,
						"access",
					),
				),
				accessToken,
			);
			assert.equal((await select()).status, 409);
			assert.equal(probes, 2);
			assert.equal(scheduled, 1);
		});
	}
});
