import { createHmac } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import { campaignCurrency } from "../../tracking/attribution/campaign-constraints.mjs";
import { providerFetch } from "../http.ts";
import { minorUnits } from "../money.ts";
import {
	ConnectorError,
	type ProviderAdapter,
	type SourceFact,
} from "../types.ts";

function config() {
	const appId = process.env.META_APP_ID;
	const secret = process.env.META_APP_SECRET;
	const redirectUri = process.env.META_REDIRECT_URI;
	const version = process.env.META_GRAPH_VERSION || "v27.0";
	if (!appId || !secret || !redirectUri || !/^v\d+\.\d+$/.test(version)) {
		throw new ConnectorError(
			"error",
			"Meta Ads is not configured for this application.",
		);
	}
	return { appId, secret, redirectUri, version };
}

const graphError = z.object({
	error: z.object({
		code: z.number().optional(),
		is_transient: z.boolean().optional(),
	}),
});

async function request(url: URL, init?: RequestInit): Promise<unknown> {
	for (let attempt = 0; ; attempt++) {
		const response = await providerFetch(url, init);
		const body: unknown = await response.json().catch(() => null);
		const parsed = graphError.safeParse(body);
		if (response.ok && !parsed.success && body !== null) {
			return body;
		}
		const code = parsed.success ? parsed.data.error.code : undefined;
		if (
			response.status === 401 ||
			response.status === 403 ||
			[10, 102, 190, 200].includes(code ?? 0)
		) {
			throw new ConnectorError(
				"needs_reconnect",
				"Meta access expired or was revoked. Reconnect Meta Ads and grant access to the ad account.",
			);
		}
		// Graph can report throttling in a 400 response with a provider error code.
		const retryable =
			parsed.success &&
			(parsed.data.error.is_transient ||
				[4, 17, 32, 613, 80000, 80004].includes(code ?? 0));
		if (!retryable || attempt >= 2) {
			throw new ConnectorError(
				"error",
				retryable
					? "Meta is rate limiting this account. Sync again later."
					: "Meta could not complete this request. Check the account and try again.",
			);
		}
		await delay(500 * 2 ** attempt);
	}
}

const tokenResult = z.object({
	access_token: z.string().min(1),
	expires_in: z.number().int().positive().optional(),
});

async function exchange(params: Record<string, string>) {
	const { appId, secret, version } = config();
	const url = new URL(
		`https://graph.facebook.com/${version}/oauth/access_token`,
	);
	const result = tokenResult.safeParse(
		await request(url, {
			method: "POST",
			body: new URLSearchParams({
				client_id: appId,
				client_secret: secret,
				...params,
			}),
		}),
	);
	if (!result.success) {
		throw new ConnectorError(
			"needs_reconnect",
			"Meta did not authorize the connection. Reconnect and try again.",
		);
	}
	return result.data;
}

const pageEnvelope = z.object({
	data: z.array(z.unknown()),
	paging: z
		.object({
			next: z.string().optional(),
			cursors: z.object({ after: z.string().optional() }).optional(),
		})
		.optional(),
});

async function* pages(
	edge: string,
	accessToken: string,
	params: Record<string, string>,
): AsyncGenerator<unknown[]> {
	const { version, secret } = config();
	const url = new URL(`https://graph.facebook.com/${version}/${edge}`);
	url.search = new URLSearchParams({
		...params,
		limit: "200",
		appsecret_proof: createHmac("sha256", secret)
			.update(accessToken)
			.digest("hex"),
	}).toString();
	const headers = { Authorization: `Bearer ${accessToken}` };
	const cursors = new Set<string>();
	for (;;) {
		const page = pageEnvelope.safeParse(await request(url, { headers }));
		if (!page.success) {
			throw new ConnectorError(
				"error",
				"Meta returned incomplete data. Sync again.",
			);
		}
		yield page.data.data;
		if (!page.data.paging?.next) {
			return;
		}
		const cursor = page.data.paging.cursors?.after;
		if (!cursor || cursors.has(cursor)) {
			throw new ConnectorError(
				"error",
				"Meta returned an incomplete results page. Sync again.",
			);
		}
		cursors.add(cursor);
		// Reconstruct the next request on the original trusted edge.
		url.searchParams.set("after", cursor);
	}
}

const permission = z.object({ permission: z.string(), status: z.string() });
const adAccount = z.object({
	id: z.string().regex(/^act_\d+$/),
	name: z.string().trim().min(1),
});
const insight = z.object({
	campaign_id: z.string().regex(/^\d+$/),
	campaign_name: z.string().trim().min(1),
	account_currency: campaignCurrency,
	date_start: z.iso.date(),
	spend: z.string().min(1),
	clicks: z
		.string()
		.regex(/^\d+$/)
		.transform(Number)
		.pipe(z.int().nonnegative()),
});

export function normalizeMetaInsight(record: unknown): SourceFact {
	const parsed = insight.safeParse(record);
	if (!parsed.success) {
		throw new ConnectorError(
			"error",
			"Meta returned an invalid campaign total. Sync again.",
		);
	}
	const item = parsed.data;
	return {
		key: `${item.campaign_id}/${item.date_start}`,
		date: item.date_start,
		currency: item.account_currency,
		channel: "Meta Ads",
		campaign:
			item.campaign_name.replaceAll("\0", "").trim().slice(0, 200) ||
			item.campaign_id,
		campaignId: item.campaign_id,
		sales: 0,
		refunds: 0,
		spend: minorUnits(item.spend, item.account_currency),
		costs: 0,
		orders: 0,
		clicks: item.clicks,
	};
}

export const meta: ProviderAdapter = {
	id: "meta",
	clickLabel: "Meta ad clicks (all)",
	setup: {
		requiredEnv: ["META_APP_ID", "META_APP_SECRET", "META_REDIRECT_URI"],
		access: "External advertisers require Advanced Access to ads_read.",
	},
	kind: "ads",
	getAuthUrl({ state }) {
		const { appId, redirectUri, version } = config();
		const url = new URL(`https://www.facebook.com/${version}/dialog/oauth`);
		url.search = new URLSearchParams({
			client_id: appId,
			redirect_uri: redirectUri,
			state,
			scope: "ads_read",
			response_type: "code",
			auth_type: "rerequest",
		}).toString();
		return url.toString();
	},
	async handleCallback(params) {
		const code = params.get("code");
		if (!code) {
			throw new ConnectorError(
				"needs_reconnect",
				"Meta did not authorize this connection.",
			);
		}
		const short = await exchange({
			code,
			redirect_uri: config().redirectUri,
		});
		const long = await exchange({
			grant_type: "fb_exchange_token",
			fb_exchange_token: short.access_token,
		});
		const scopes = new Set<string>();
		for await (const rows of pages("me/permissions", long.access_token, {
			fields: "permission,status",
		})) {
			for (const record of rows) {
				const result = permission.safeParse(record);
				if (result.success && result.data.status === "granted") {
					scopes.add(result.data.permission);
				}
			}
		}
		if (!scopes.has("ads_read")) {
			throw new ConnectorError(
				"needs_reconnect",
				"Meta Ads needs the ads_read permission. Reconnect and allow ad reporting.",
			);
		}
		const accounts = new Map<string, { id: string; name: string }>();
		for await (const rows of pages("me/adaccounts", long.access_token, {
			fields: "id,name",
		})) {
			for (const record of rows) {
				const result = adAccount.safeParse(record);
				if (!result.success) {
					throw new ConnectorError(
						"error",
						"Meta returned an invalid ad account. Try connecting again.",
					);
				}
				accounts.set(result.data.id, {
					id: result.data.id,
					name: result.data.name,
				});
			}
		}
		return {
			tokens: {
				accessToken: long.access_token,
				expiresAt: long.expires_in
					? new Date(Date.now() + long.expires_in * 1000)
					: undefined,
				scopes: [...scopes],
			},
			accounts: [...accounts.values()],
		};
	},
	async refreshToken() {
		// Facebook Login returns no renewable server-side refresh token.
		throw new ConnectorError(
			"needs_reconnect",
			"Reconnect Meta Ads to renew access to this ad account.",
		);
	},
	async *fetchData(account, tokens, range) {
		if (!/^act_\d+$/.test(account.id)) {
			throw new ConnectorError(
				"error",
				"The Meta ad account ID is invalid.",
			);
		}
		const day = 86_400_000;
		const lastDay = Date.parse(range.until.slice(0, 10));
		for (
			let first = Date.parse(range.since.slice(0, 10));
			first <= lastDay;
			first += 7 * day
		) {
			const timeRange = {
				since: new Date(first).toISOString().slice(0, 10),
				until: new Date(Math.min(first + 6 * day, lastDay))
					.toISOString()
					.slice(0, 10),
			};
			for await (const rows of pages(
				`${account.id}/insights`,
				tokens.accessToken,
				{
					level: "campaign",
					time_increment: "1",
					time_range: JSON.stringify(timeRange),
					fields: "campaign_id,campaign_name,date_start,account_currency,spend,clicks",
				},
			)) {
				yield rows.map(normalizeMetaInsight);
			}
		}
	},
};
