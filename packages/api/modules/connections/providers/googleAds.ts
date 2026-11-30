import { z } from "zod";
import { campaignCurrency } from "../../tracking/attribution/campaign-constraints.mjs";
import { providerFetch } from "../http.ts";
import { minorUnits } from "../money.ts";
import {
	ConnectorError,
	type ProviderAccount,
	type ProviderAdapter,
	type SourceFact,
	type Tokens,
} from "../types.ts";

const scope = "https://www.googleapis.com/auth/adwords";
const customerId = z.string().regex(/^\d{10}$/);
const invalidData = () =>
	new ConnectorError(
		"error",
		"Google Ads returned incomplete reporting data. Try syncing again.",
	);
const reconnect = () =>
	new ConnectorError(
		"needs_reconnect",
		"Reconnect Google Ads with permission to read the ad account.",
	);

function config() {
	const clientId = process.env.GOOGLE_ADS_CLIENT_ID;
	const clientSecret = process.env.GOOGLE_ADS_CLIENT_SECRET;
	const redirectUri = process.env.GOOGLE_ADS_REDIRECT_URI;
	const version = process.env.GOOGLE_ADS_API_VERSION || "v26";
	if (!clientId || !clientSecret || !redirectUri || !/^v\d+$/.test(version)) {
		throw new ConnectorError(
			"setup_required",
			"Configure the Google Ads web OAuth client, callback and API version.",
		);
	}
	return { clientId, clientSecret, redirectUri, version };
}

const tokenResponse = z.object({
	access_token: z.string().min(1),
	refresh_token: z.string().min(1).optional(),
	expires_in: z.number().int().positive(),
	scope: z.string().optional(),
});

async function exchange(
	params: Record<string, string>,
	previous?: Tokens,
): Promise<Tokens> {
	const { clientId, clientSecret } = config();
	const response = await providerFetch(
		"https://oauth2.googleapis.com/token",
		{
			method: "POST",
			body: new URLSearchParams({
				client_id: clientId,
				client_secret: clientSecret,
				...params,
			}),
		},
	);
	const json: unknown = await response.json().catch(() => null);
	if (!response.ok) {
		const fault = z.object({ error: z.string() }).safeParse(json);
		if (
			fault.success &&
			[
				"invalid_client",
				"unauthorized_client",
				"redirect_uri_mismatch",
			].includes(fault.data.error)
		) {
			throw new ConnectorError(
				"setup_required",
				"Check the Google Ads OAuth client and registered callback.",
			);
		}
		if (
			fault.success &&
			["invalid_grant", "access_denied", "invalid_scope"].includes(
				fault.data.error,
			)
		) {
			throw reconnect();
		}
		throw new ConnectorError(
			"error",
			"Google Ads could not complete the token exchange. Try again.",
		);
	}
	const parsed = tokenResponse.safeParse(json);
	if (!parsed.success) {
		throw invalidData();
	}
	const grant = parsed.data;
	// OAuth permits omitting the scope when it matches the one requested.
	const scopes =
		grant.scope === undefined
			? (previous?.scopes ?? [scope])
			: grant.scope.split(/\s+/);
	const refreshToken = grant.refresh_token ?? previous?.refreshToken;
	if (!scopes.includes(scope) || !refreshToken) {
		throw reconnect();
	}
	return {
		accessToken: grant.access_token,
		refreshToken,
		scopes,
		expiresAt: new Date(Date.now() + grant.expires_in * 1000),
	};
}

// A reporting account can have multiple authorized manager paths. Only an account-specific
// access denial allows trying another path; expired grants and project errors apply to all.
class ProductionAccessError extends ConnectorError {
	constructor() {
		super(
			"setup_required",
			"Request production reporting access for the Google Ads API in the OAuth client’s Google Cloud project.",
		);
	}
}

class AccountAccessError extends ConnectorError {
	constructor() {
		super(
			"needs_reconnect",
			"Google Ads no longer permits reporting on this account. Reconnect with an authorized account.",
		);
	}
}

const faultResponse = z.object({
	error: z.object({
		details: z
			.array(
				z.object({
					reason: z.string().optional(),
					errors: z
						.array(
							z.object({
								errorCode: z
									.record(z.string(), z.string())
									.optional(),
							}),
						)
						.optional(),
				}),
			)
			.optional(),
	}),
});

async function adsRequest(
	path: string,
	accessToken: string,
	search?: { query: string; pageToken?: string },
	loginId?: string,
) {
	const { version } = config();
	const headers = new Headers({ Authorization: `Bearer ${accessToken}` });
	if (loginId) {
		headers.set("login-customer-id", loginId);
	}
	if (search) {
		headers.set("content-type", "application/json");
	}
	const response = await providerFetch(
		`https://googleads.googleapis.com/${version}/${path}`,
		{
			method: search ? "POST" : "GET",
			headers,
			body: search ? JSON.stringify(search) : undefined,
		},
		true,
	);
	const json: unknown = await response.json().catch(() => null);
	if (response.ok) {
		return json;
	}
	const fault = faultResponse.safeParse(json);
	const details = fault.success ? (fault.data.error.details ?? []) : [];
	const reasons = new Set(
		details.flatMap((d) => [
			d.reason,
			...(d.errors ?? []).flatMap((e) =>
				Object.values(e.errorCode ?? {}),
			),
		]),
	);
	if (
		[
			"CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION",
			"ORGANIZATION_NOT_APPROVED",
			"DEVELOPER_TOKEN_NOT_APPROVED",
		].some((code) => reasons.has(code))
	) {
		throw new ProductionAccessError();
	}
	if (
		[
			"CLOUD_PROJECT_NOT_FOUND",
			"DEVELOPER_TOKEN_PROHIBITED",
			"SERVICE_DISABLED",
		].some((code) => reasons.has(code))
	) {
		throw new ConnectorError(
			"setup_required",
			"Check the Google Ads API configuration for the OAuth client’s Google Cloud project.",
		);
	}
	if (
		[
			"USER_PERMISSION_DENIED",
			"CUSTOMER_NOT_ENABLED",
			"CUSTOMER_NOT_FOUND",
			"INVALID_LOGIN_CUSTOMER_ID_SERVING_CUSTOMER_ID_COMBINATION",
		].some((code) => reasons.has(code))
	) {
		throw new AccountAccessError();
	}
	if (
		response.status === 401 ||
		response.status === 403 ||
		reasons.has("OAUTH_TOKEN_REVOKED")
	) {
		throw reconnect();
	}
	throw new ConnectorError(
		"error",
		"Google Ads could not read the requested data. Try syncing again.",
	);
}

const searchPage = z
	.object({
		results: z.array(z.unknown()).optional(),
		fieldMask: z.string().min(1).optional(),
		nextPageToken: z.string().optional(),
	})
	.refine(
		(page) => page.results !== undefined || page.fieldMask !== undefined,
	);

async function readPage(
	id: string,
	accessToken: string,
	query: string,
	loginId?: string,
	pageToken?: string,
) {
	const parsed = searchPage.safeParse(
		await adsRequest(
			`customers/${id}/googleAds:search`,
			accessToken,
			{ query, pageToken },
			loginId,
		),
	);
	if (!parsed.success) {
		throw invalidData();
	}
	return parsed.data;
}

async function* pages(
	id: string,
	accessToken: string,
	query: string,
	loginId?: string,
) {
	const visited = new Set<string>();
	let pageToken: string | undefined;
	do {
		const page = await readPage(id, accessToken, query, loginId, pageToken);
		pageToken = page.nextPageToken;
		if (pageToken) {
			if (visited.has(pageToken)) {
				throw invalidData();
			}
			visited.add(pageToken);
		}
		yield page.results ?? [];
	} while (pageToken);
}

async function directCustomers(accessToken: string) {
	const parsed = z
		.object({
			resourceNames: z
				.array(z.string().regex(/^customers\/\d{10}$/))
				.default([]),
		})
		.strict()
		.safeParse(
			await adsRequest("customers:listAccessibleCustomers", accessToken),
		);
	if (!parsed.success) {
		throw invalidData();
	}
	return [
		...new Set(
			parsed.data.resourceNames.map((name) =>
				name.slice("customers/".length),
			),
		),
	];
}

const customer = z.object({
	id: customerId,
	descriptiveName: z.string().optional(),
	manager: z.boolean().default(false),
	status: z.string(),
});

async function accountsFromRoot(
	root: string,
	accessToken: string,
): Promise<ProviderAccount[]> {
	const query =
		"SELECT customer.id, customer.descriptive_name, customer.manager, customer.status FROM customer LIMIT 1";
	const page = await readPage(root, accessToken, query);
	const parsed = z.object({ customer }).safeParse(page.results?.[0]);
	if (!parsed.success || parsed.data.customer.id !== root) {
		throw invalidData();
	}
	const info = parsed.data.customer;
	if (info.status !== "ENABLED") {
		return [];
	}
	if (!info.manager) {
		return [{ id: root, name: info.descriptiveName?.trim() || root }];
	}

	// customer_client includes every descendant when level is unrestricted.
	const clientQuery =
		"SELECT customer_client.id, customer_client.descriptive_name, customer_client.manager, customer_client.status FROM customer_client WHERE customer_client.manager = FALSE AND customer_client.status = 'ENABLED'";
	const candidates: ProviderAccount[] = [];
	for await (const rows of pages(root, accessToken, clientQuery, root)) {
		for (const row of rows) {
			const result = z
				.object({ customerClient: customer })
				.safeParse(row);
			if (!result.success) {
				throw invalidData();
			}
			const child = result.data.customerClient;
			if (!child.manager && child.status === "ENABLED") {
				candidates.push({
					id: child.id,
					name: child.descriptiveName?.trim() || child.id,
				});
			}
		}
	}
	return candidates;
}

async function discover(accessToken: string) {
	const accounts = new Map<string, ProviderAccount>();
	let productionError: ProductionAccessError | undefined;
	// A Google login can include both production accounts and usable test accounts.
	async function accessible<T>(
		read: () => Promise<T>,
	): Promise<T | undefined> {
		try {
			return await read();
		} catch (error) {
			if (error instanceof ProductionAccessError) {
				productionError = error;
			} else if (!(error instanceof AccountAccessError)) {
				throw error;
			}
			return undefined;
		}
	}
	for (const root of await directCustomers(accessToken)) {
		const candidates =
			(await accessible(() => accountsFromRoot(root, accessToken))) ?? [];
		for (let index = 0; index < candidates.length; index += 5) {
			await Promise.all(
				candidates.slice(index, index + 5).map(async (account) => {
					if (accounts.has(account.id)) {
						return;
					}
					// Manager directories can include clients this particular user cannot report on.
					const report = await accessible(() =>
						readPage(
							account.id,
							accessToken,
							"SELECT campaign.id, metrics.clicks FROM campaign LIMIT 1",
							root === account.id ? undefined : root,
						),
					);
					if (report) {
						accounts.set(account.id, account);
					}
				}),
			);
		}
	}
	if (productionError && !accounts.size) {
		throw productionError;
	}
	return [...accounts.values()].sort(
		(a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
	);
}

const integer = z.string().regex(/^\d{1,19}$/);
const campaignRow = z.object({
	customer: z.object({ currencyCode: campaignCurrency }),
	campaign: z.object({ id: integer, name: z.string().min(1) }),
	segments: z.object({ date: z.iso.date() }),
	metrics: z.object({
		costMicros: integer.optional(),
		clicks: integer.transform(Number).pipe(z.int().nonnegative()),
	}),
});

export function normalizeGoogleCampaign(row: unknown): SourceFact {
	const result = campaignRow.safeParse(row);
	if (!result.success) {
		throw invalidData();
	}
	const { customer, campaign, segments, metrics } = result.data;
	const micros = metrics.costMicros?.padStart(7, "0");
	return {
		key: `${campaign.id}/${segments.date}`,
		date: segments.date,
		currency: customer.currencyCode,
		channel: "Google Ads",
		campaign:
			campaign.name.replaceAll("\0", "").trim().slice(0, 200) ||
			campaign.id,
		campaignId: campaign.id,
		sales: 0,
		refunds: 0,
		orders: 0,
		costs: 0,
		clicks: metrics.clicks,
		spend: micros
			? minorUnits(
					`${micros.slice(0, -6)}.${micros.slice(-6)}`,
					customer.currencyCode,
				)
			: null,
	};
}

async function* loginPaths(id: string, accessToken: string) {
	yield undefined;
	// Resolve current manager permissions, retaining the same customer ID on reconnect
	// even when the user's authorized manager changes.
	for (const root of await directCustomers(accessToken)) {
		if (root !== id) {
			yield root;
		}
	}
}

export const googleAds: ProviderAdapter = {
	id: "google-ads",
	kind: "ads",
	clickLabel: "Google Ads clicks",
	setup: {
		requiredEnv: [
			"GOOGLE_ADS_CLIENT_ID",
			"GOOGLE_ADS_CLIENT_SECRET",
			"GOOGLE_ADS_REDIRECT_URI",
		],
		reviewEnv: "GOOGLE_ADS_APPROVAL_STATUS",
		access: "Production accounts require Google Cloud project access at Explorer level or higher.",
	},
	getAuthUrl({ state }) {
		const { clientId, redirectUri } = config();
		const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
		url.search = new URLSearchParams({
			client_id: clientId,
			redirect_uri: redirectUri,
			response_type: "code",
			scope,
			access_type: "offline",
			prompt: "consent",
			state,
		}).toString();
		return url.toString();
	},
	async handleCallback(params) {
		const code = params.get("code");
		if (!code || params.has("error")) {
			throw reconnect();
		}
		const tokens = await exchange({
			grant_type: "authorization_code",
			redirect_uri: config().redirectUri,
			code,
		});
		return { tokens, accounts: await discover(tokens.accessToken) };
	},
	async refreshToken(_account, tokens) {
		if (!tokens.refreshToken) {
			throw reconnect();
		}
		return exchange(
			{ grant_type: "refresh_token", refresh_token: tokens.refreshToken },
			tokens,
		);
	},
	async *fetchData(account, tokens, range) {
		const id = customerId.safeParse(account.id);
		const since = z.iso.date().safeParse(range.since.slice(0, 10));
		const until = z.iso.date().safeParse(range.until.slice(0, 10));
		if (
			!id.success ||
			!since.success ||
			!until.success ||
			since.data > until.data
		) {
			throw invalidData();
		}
		const query = `SELECT customer.currency_code, campaign.id, campaign.name, segments.date, metrics.cost_micros, metrics.clicks FROM campaign WHERE segments.date BETWEEN '${since.data}' AND '${until.data}'`;
		for await (const loginId of loginPaths(id.data, tokens.accessToken)) {
			let receivedPage = false;
			try {
				for await (const rows of pages(
					id.data,
					tokens.accessToken,
					query,
					loginId,
				)) {
					receivedPage = true;
					yield rows.map((row) => {
						const fact = normalizeGoogleCampaign(row);
						if (fact.date < since.data || fact.date > until.data) {
							throw invalidData();
						}
						return fact;
					});
				}
				return;
			} catch (error) {
				if (receivedPage || !(error instanceof AccountAccessError)) {
					throw error;
				}
			}
		}
		throw new AccountAccessError();
	},
};
