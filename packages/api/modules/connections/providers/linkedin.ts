import { z } from "zod";
import { campaignCurrency } from "../../tracking/attribution/campaign-constraints.mjs";
import { providerFetch } from "../http.ts";
import { minorUnits } from "../money.ts";
import {
	ConnectorError,
	type ProviderAdapter,
	type SourceFact,
	type Tokens,
} from "../types.ts";

const scopes = ["r_ads", "r_ads_reporting"];
const rest = "https://api.linkedin.com/rest/";
const day = 86_400_000;
const pageSize = 50;
const invalid = () =>
	new ConnectorError(
		"error",
		"LinkedIn returned incomplete or invalid ad data. Try syncing again.",
	);
const reconnect = () =>
	new ConnectorError(
		"needs_reconnect",
		"Reconnect LinkedIn Ads and grant access to the ad account and its reports.",
	);

function config() {
	const clientId = process.env.LINKEDIN_CLIENT_ID;
	const secret = process.env.LINKEDIN_CLIENT_SECRET;
	const redirectUri = process.env.LINKEDIN_REDIRECT_URI;
	const version = process.env.LINKEDIN_API_VERSION || "202611";
	if (
		!clientId ||
		!secret ||
		!redirectUri ||
		!/^20\d{2}(0[1-9]|1[0-2])$/.test(version)
	) {
		throw new ConnectorError(
			"setup_required",
			"Configure the LinkedIn Ads application and callback URL.",
		);
	}
	return { clientId, secret, redirectUri, version };
}

const grant = z.object({
	access_token: z.string().min(1),
	refresh_token: z.string().min(1).optional(),
	expires_in: z.int().positive(),
	scope: z.string().optional(),
});

async function exchange(
	params: Record<string, string>,
	previousScopes = scopes,
): Promise<Tokens> {
	const { clientId, secret } = config();
	const response = await providerFetch(
		"https://www.linkedin.com/oauth/v2/accessToken",
		{
			method: "POST",
			body: new URLSearchParams({
				client_id: clientId,
				client_secret: secret,
				...params,
			}),
		},
	);
	const body: unknown = await response.json().catch(() => null);
	if (!response.ok) {
		const code = z.object({ error: z.string() }).safeParse(body)
			.data?.error;
		if (
			code === "invalid_scope" ||
			code === "unauthorized_scope_error" ||
			code === "invalid_client"
		) {
			throw new ConnectorError(
				"setup_required",
				"Check the LinkedIn application credentials and Advertising API permissions.",
			);
		}
		if (
			response.status === 400 ||
			response.status === 401 ||
			response.status === 403
		) {
			throw reconnect();
		}
		throw new ConnectorError(
			"error",
			"LinkedIn could not complete the token exchange. Try again later.",
		);
	}
	const token = grant.safeParse(body);
	if (!token.success) {
		throw invalid();
	}
	const granted =
		token.data.scope?.split(/(?:%20|[\s,+])+/).filter(Boolean) ??
		previousScopes;
	if (!scopes.every((scope) => granted.includes(scope))) {
		throw reconnect();
	}
	return {
		accessToken: token.data.access_token,
		refreshToken: token.data.refresh_token ?? params.refresh_token,
		expiresAt: new Date(Date.now() + token.data.expires_in * 1000),
		scopes: granted,
	};
}

async function read<T>(
	path: string,
	token: string,
	schema: z.ZodType<T>,
): Promise<T> {
	const response = await providerFetch(rest + path, {
		headers: {
			Authorization: `Bearer ${token}`,
			"LinkedIn-Version": config().version,
			"X-Restli-Protocol-Version": "2.0.0",
		},
	});
	if (response.status === 401 || response.status === 403) {
		throw reconnect();
	}
	if (!response.ok) {
		throw new ConnectorError(
			"error",
			"LinkedIn could not read the ad account. Check its status and try again.",
		);
	}
	const result = schema.safeParse(await response.json().catch(() => null));
	if (!result.success) {
		throw invalid();
	}
	return result.data;
}

const id = z.union([
	z.int().positive().transform(String),
	z.string().regex(/^[1-9]\d{0,19}$/),
]);
const name = z
	.string()
	.transform((value) => value.replaceAll("\0", "").trim().slice(0, 200))
	.pipe(z.string().min(1));
const account = z.object({ id, name });
const campaign = z.object({ id, name, account: z.string() });

async function* search<T>(path: string, token: string, schema: z.ZodType<T>) {
	const page = z.object({
		elements: z.array(schema).max(pageSize),
		metadata: z
			.object({ nextPageToken: z.string().min(1).nullish() })
			.optional(),
	});
	const seen = new Set<string>();
	let cursor = "";
	do {
		const nextPage: z.infer<typeof page> = await read(
			`${path}&pageSize=${pageSize}${cursor ? `&pageToken=${encodeURIComponent(cursor)}` : ""}`,
			token,
			page,
		);
		yield nextPage.elements;
		cursor = nextPage.metadata?.nextPageToken ?? "";
		if (cursor && seen.has(cursor)) {
			throw invalid();
		}
		seen.add(cursor);
	} while (cursor);
}

const dateParts = z
	.object({
		year: z.int().min(1000).max(9999),
		month: z.int().min(1).max(12),
		day: z.int().min(1).max(31),
	})
	.transform(
		({ year, month, day }) =>
			`${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
	)
	.pipe(z.iso.date());
const insight = z.object({
	dateRange: z.object({ start: dateParts, end: dateParts }),
	pivotValues: z.tuple([
		z.string().regex(/^urn:li:sponsoredCampaign:[1-9]\d*$/),
	]),
	clicks: z.int().nonnegative(),
	costInLocalCurrency: z
		.string()
		.regex(/^\d+(?:\.\d+)?$/)
		.nullish(),
});
const analytics = z.object({
	elements: z.array(insight),
	paging: z
		.object({ links: z.array(z.object({ rel: z.string() })) })
		.optional(),
});

function queryDate(date: string) {
	const [year, month, day] = date.split("-").map(Number);
	return `(year:${year},month:${month},day:${day})`;
}

async function* campaignTotals(
	campaigns: Map<string, string>,
	currency: string,
	token: string,
	since: string,
	until: string,
) {
	const urns = [...campaigns.keys()].map((id) =>
		encodeURIComponent(`urn:li:sponsoredCampaign:${id}`),
	);
	const last = Date.parse(until);
	// adAnalytics has no pagination and caps responses at 15,000 rows. At most 50 campaigns x 7 days per request.
	for (let start = Date.parse(since); start <= last; start += 7 * day) {
		const firstDate = new Date(start).toISOString().slice(0, 10);
		const lastDate = new Date(Math.min(last, start + 6 * day))
			.toISOString()
			.slice(0, 10);
		const range = `(start:${queryDate(firstDate)},end:${queryDate(lastDate)})`;
		const data = await read(
			`adAnalytics?q=analytics&pivot=CAMPAIGN&timeGranularity=DAILY&fields=pivotValues,dateRange,costInLocalCurrency,clicks&campaigns=List(${urns.join(",")})&dateRange=${range}`,
			token,
			analytics,
		);
		if (data.paging?.links.some((link) => link.rel === "next")) {
			throw invalid();
		}
		const keys = new Set<string>();
		const rows: SourceFact[] = data.elements.map((item) => {
			const campaignId = item.pivotValues[0].slice(
				"urn:li:sponsoredCampaign:".length,
			);
			const label = campaigns.get(campaignId);
			const date = item.dateRange.start;
			const key = `${campaignId}/${date}`;
			if (
				!label ||
				date !== item.dateRange.end ||
				date < firstDate ||
				date > lastDate ||
				keys.has(key)
			) {
				throw invalid();
			}
			keys.add(key);
			return {
				key,
				date,
				currency,
				channel: "LinkedIn Ads",
				campaignId,
				campaign: label,
				spend:
					item.costInLocalCurrency == null
						? null
						: minorUnits(item.costInLocalCurrency, currency),
				clicks: item.clicks,
				orders: 0,
				sales: 0,
				refunds: 0,
				costs: 0,
			};
		});
		yield rows;
	}
}

export const linkedin: ProviderAdapter = {
	id: "linkedin",
	kind: "ads",
	clickLabel: "LinkedIn chargeable clicks",
	setup: {
		requiredEnv: [
			"LINKEDIN_CLIENT_ID",
			"LINKEDIN_CLIENT_SECRET",
			"LINKEDIN_REDIRECT_URI",
		],
		reviewEnv: "LINKEDIN_ADS_APPROVAL_STATUS",
		access: "Requires LinkedIn Advertising API approval and an authorized ad account.",
	},
	getAuthUrl({ state }) {
		const { clientId, redirectUri } = config();
		const url = new URL("https://www.linkedin.com/oauth/v2/authorization");
		url.search = new URLSearchParams({
			client_id: clientId,
			redirect_uri: redirectUri,
			response_type: "code",
			scope: scopes.join(" "),
			state,
		}).toString();
		return url.toString();
	},
	async handleCallback(params) {
		const code = params.get("code");
		if (!code || params.getAll("code").length !== 1) {
			throw reconnect();
		}
		const tokens = await exchange({
			grant_type: "authorization_code",
			code,
			redirect_uri: config().redirectUri,
		});
		const accounts = new Map<string, { id: string; name: string }>();
		for await (const page of search(
			"adAccounts?q=search",
			tokens.accessToken,
			account,
		)) {
			for (const item of page) {
				accounts.set(item.id, item);
			}
		}
		return { accounts: [...accounts.values()], tokens };
	},
	async verifyAccount(selected, tokens) {
		const accountId = id.parse(selected.id);
		const date = queryDate(
			new Date(Date.now() - day).toISOString().slice(0, 10),
		);
		const urn = encodeURIComponent(`urn:li:sponsoredAccount:${accountId}`);
		await read(
			`adAnalytics?q=analytics&pivot=ACCOUNT&timeGranularity=ALL&accounts=List(${urn})&dateRange=(start:${date},end:${date})&fields=clicks`,
			tokens.accessToken,
			z.object({
				elements: z.array(z.object({ clicks: z.int().nonnegative() })),
			}),
		);
	},
	async refreshToken(_account, tokens) {
		if (!tokens.refreshToken) {
			throw reconnect();
		}
		return exchange(
			{
				grant_type: "refresh_token",
				refresh_token: tokens.refreshToken,
			},
			tokens.scopes,
		);
	},
	async *fetchData(selected, tokens, range) {
		const accountId = id.parse(selected.id);
		const info = await read(
			`adAccounts/${accountId}`,
			tokens.accessToken,
			z.object({ id, currency: campaignCurrency }),
		);
		if (info.id !== accountId) {
			throw invalid();
		}
		const since = z.iso.date().parse(range.since.slice(0, 10));
		const until = z.iso.date().parse(range.until.slice(0, 10));
		if (since > until) {
			throw invalid();
		}
		const statuses =
			"ACTIVE,PAUSED,ARCHIVED,COMPLETED,CANCELED,DRAFT,PENDING_DELETION,REMOVED";
		const path = `adAccounts/${accountId}/adCampaigns?q=search&search=(status:(values:List(${statuses})))`;
		const seen = new Set<string>();
		for await (const page of search(path, tokens.accessToken, campaign)) {
			const names = new Map<string, string>();
			for (const item of page) {
				if (
					item.account !== `urn:li:sponsoredAccount:${accountId}` ||
					seen.has(item.id)
				) {
					throw invalid();
				}
				seen.add(item.id);
				names.set(item.id, item.name);
			}
			if (names.size) {
				yield* campaignTotals(
					names,
					info.currency,
					tokens.accessToken,
					since,
					until,
				);
			}
		}
	},
};
