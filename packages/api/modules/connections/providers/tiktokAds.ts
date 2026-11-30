import { z } from "zod";
import { campaignCurrency } from "../../tracking/attribution/campaign-constraints.mjs";
import { providerFetch } from "../http.ts";
import { minorUnits } from "../money.ts";
import {
	ConnectorError,
	type ProviderAdapter,
	type SourceFact,
} from "../types.ts";

const api = "https://business-api.tiktok.com/open_api/v2.0/";
const advertiserId = z.string().regex(/^\d{1,32}$/);
const authResult = z.object({
	access_token: z.string().min(1),
	advertiser_ids: z.array(advertiserId),
	scope: z.array(z.number()),
});
const envelope = z.object({
	code: z.int(),
	message: z.string().optional(),
	data: z.unknown().optional(),
});
const reportRow = z.object({
	dimensions: z.object({
		campaign_id: advertiserId,
		stat_time_day: z.iso.date(),
	}),
	metrics: z.object({
		campaign_name: z.string().nullish(),
		currency: campaignCurrency,
		spend: z.string().nullish(),
		clicks: z
			.string()
			.regex(/^\d+$/)
			.transform(Number)
			.pipe(z.int().nonnegative()),
	}),
});
const reportPage = z.object({
	list: z.array(reportRow),
	page_info: z.object({
		page: z.int().positive(),
		total_page: z.int().nonnegative(),
		total_number: z.int().nonnegative(),
	}),
	extra_info: z
		.object({ search_ads_throttle: z.string().optional() })
		.optional(),
});

function config() {
	const appId = process.env.TIKTOK_APP_ID;
	const secret = process.env.TIKTOK_APP_SECRET;
	const redirectUri = process.env.TIKTOK_REDIRECT_URI;
	if (!appId || !secret || !redirectUri) {
		throw new ConnectorError(
			"setup_required",
			"Configure the TikTok API for Business app and redirect URL.",
		);
	}
	return { appId, secret, redirectUri };
}

async function request(
	path: string,
	body: Record<string, unknown>,
	accessToken?: string,
) {
	const response = await providerFetch(
		api + path,
		{
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				...(accessToken && { "Access-Token": accessToken }),
			},
			body: JSON.stringify(body),
		},
		Boolean(accessToken), // The report POST is a read. Code exchange is single-use.
	);
	const parsed = envelope.safeParse(await response.json().catch(() => null));
	const code = parsed.success ? parsed.data.code : undefined;
	if (response.ok && parsed.success && code === 0) {
		return parsed.data.data;
	}
	const message = parsed.success ? (parsed.data.message ?? "") : "";
	if (
		[40113, 40118, 40124, 40125].includes(code ?? -1) ||
		(code === 40101 && !/auth(?:orization)?[ _]code/i.test(message)) ||
		/(app|application).{0,35}(not approved|not been approved|under review|not enabled)/i.test(
			message,
		)
	) {
		throw new ConnectorError(
			"setup_required",
			"Check the TikTok developer app credentials and reporting approval.",
		);
	}
	if (
		response.status === 401 ||
		response.status === 403 ||
		[40001, 40101, 40102, 40104, 40105, 40106, 40110, 40119].includes(
			code ?? -1,
		)
	) {
		throw new ConnectorError(
			"needs_reconnect",
			"Reconnect TikTok Ads with access to the advertiser and its reporting permission.",
		);
	}
	throw new ConnectorError(
		"error",
		"TikTok could not complete this request. Try syncing again.",
	);
}

function toFact({
	dimensions,
	metrics,
}: z.infer<typeof reportRow>): SourceFact {
	const { campaign_id: id, stat_time_day: date } = dimensions;
	const { spend, currency } = metrics;
	return {
		key: `${id}/${date}`,
		date,
		currency,
		channel: "TikTok Ads",
		campaign:
			metrics.campaign_name?.replaceAll("\0", "").trim().slice(0, 200) ||
			id,
		campaignId: id,
		sales: 0,
		refunds: 0,
		spend:
			spend == null || spend === "-" ? null : minorUnits(spend, currency),
		costs: 0,
		orders: 0,
		// TikTok's clicks metric is "Clicks (destination)".
		clicks: metrics.clicks,
	};
}

async function readReportPage(
	accountId: string,
	token: string,
	start: string,
	end: string,
	page: number,
	pageSize: number,
) {
	const parsed = reportPage.safeParse(
		await request(
			"report/integrated/get/",
			{
				advertiser_ids: [accountId],
				dimensions: ["campaign_id", "stat_time_day"],
				metrics: ["campaign_name", "currency", "spend", "clicks"],
				filtering: [
					{
						field_name: "campaign_status",
						filter_type: "IN",
						filter_values: ["STATUS_ALL"],
					},
				],
				start_date: start,
				end_date: end,
				query_in_utc0: false,
				page_size: pageSize,
				page,
			},
			token,
		),
	);
	if (!parsed.success) {
		throw new ConnectorError(
			"error",
			"TikTok returned an invalid campaign report.",
		);
	}
	return parsed.data;
}

async function* dailyReports(
	accountId: string,
	token: string,
	start: string,
	end: string,
) {
	const seen = new Set<string>();
	let expectedRows: number | undefined;
	for (let page = 1; ; page++) {
		const result = await readReportPage(
			accountId,
			token,
			start,
			end,
			page,
			1000,
		);
		const { list, page_info: info, extra_info: extra } = result;
		expectedRows ??= info.total_number;
		const last = page >= info.total_page;
		if (
			extra?.search_ads_throttle ||
			info.page !== page ||
			info.total_number !== expectedRows ||
			(!last && !list.length) ||
			(info.total_number > 0 && page > info.total_page)
		) {
			throw new ConnectorError(
				"error",
				"TikTok returned an incomplete campaign report.",
			);
		}
		const facts = list.map(toFact);
		for (const fact of facts) {
			if (fact.date < start || fact.date > end || seen.has(fact.key)) {
				throw new ConnectorError(
					"error",
					"TikTok returned an inconsistent campaign report.",
				);
			}
			seen.add(fact.key);
		}
		if (last && seen.size !== expectedRows) {
			throw new ConnectorError(
				"error",
				"TikTok returned an incomplete campaign report.",
			);
		}
		yield facts;
		if (last) {
			return;
		}
	}
}

export const tiktokAds: ProviderAdapter = {
	id: "tiktok-ads",
	kind: "ads",
	clickLabel: "TikTok destination clicks",
	setup: {
		requiredEnv: [
			"TIKTOK_APP_ID",
			"TIKTOK_APP_SECRET",
			"TIKTOK_REDIRECT_URI",
		],
		reviewEnv: "TIKTOK_ADS_APPROVAL_STATUS",
		access: "Requires TikTok API for Business approval for reporting and an authorized advertiser account.",
	},
	getAuthUrl({ state }) {
		const { appId, redirectUri } = config();
		const url = new URL("https://business-api.tiktok.com/portal/auth");
		url.search = new URLSearchParams({
			app_id: appId,
			redirect_uri: redirectUri,
			state,
		}).toString();
		return url.toString();
	},
	async handleCallback(params, { state }) {
		const code = params.get("auth_code");
		if (!code || params.get("state") !== state) {
			throw new ConnectorError(
				"needs_reconnect",
				"TikTok did not authorize this connection.",
			);
		}
		const { appId, secret } = config();
		const result = authResult.safeParse(
			await request("oauth2/access_token/", {
				app_id: appId,
				secret,
				auth_code: code,
				is_long_term: true,
				return_advertiser_ids: true,
			}),
		);
		if (!result.success) {
			throw new ConnectorError(
				"error",
				"TikTok returned an incomplete authorization.",
			);
		}
		// Permission 44 is Consolidated Report. Parent scope 4 also grants reporting.
		const scopes = result.data.scope.filter(
			(scope) => scope === 44 || scope === 4,
		);
		if (!scopes.length) {
			throw new ConnectorError(
				"needs_reconnect",
				"Reconnect TikTok Ads and allow the Consolidated Report permission.",
			);
		}
		if (!result.data.advertiser_ids.length) {
			throw new ConnectorError(
				"needs_reconnect",
				"Authorize at least one TikTok advertiser account to connect.",
			);
		}
		return {
			tokens: {
				accessToken: result.data.access_token,
				scopes: scopes.map(String),
			},
			accounts: [...new Set(result.data.advertiser_ids)].map((id) => ({
				id,
				name: `Advertiser ${id}`,
			})),
		};
	},
	async verifyAccount(account, tokens) {
		// A successful, empty page also proves that this account granted reporting access.
		const date = new Date(Date.now() - 86_400_000)
			.toISOString()
			.slice(0, 10);
		await readReportPage(account.id, tokens.accessToken, date, date, 1, 1);
	},
	async refreshToken() {
		// Long-term advertiser grants have no scheduled expiry or refresh token.
		throw new ConnectorError(
			"needs_reconnect",
			"Reconnect TikTok Ads to authorize a new advertiser token.",
		);
	},
	async *fetchData(account, tokens, range) {
		if (!advertiserId.safeParse(account.id).success) {
			throw new ConnectorError(
				"error",
				"The TikTok advertiser ID is invalid.",
			);
		}
		const start = range.since.slice(0, 10);
		const end = range.until.slice(0, 10);
		if (
			!z.iso.date().safeParse(start).success ||
			!z.iso.date().safeParse(end).success ||
			start > end
		) {
			throw new ConnectorError(
				"error",
				"The TikTok reporting dates are invalid.",
			);
		}
		const day = 86_400_000;
		const until = Date.parse(end);
		// TikTok limits daily reporting to 30 inclusive calendar days per request.
		for (let first = Date.parse(start); first <= until; first += 30 * day) {
			const last = Math.min(first + 29 * day, until);
			yield* dailyReports(
				account.id,
				tokens.accessToken,
				new Date(first).toISOString().slice(0, 10),
				new Date(last).toISOString().slice(0, 10),
			);
		}
	},
};
