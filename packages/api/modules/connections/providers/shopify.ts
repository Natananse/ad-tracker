import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { providerFetch } from "../http.ts";
import { minorUnits } from "../money.ts";
import { campaignChannel } from "../social-campaign.ts";
import {
	ConnectorError,
	type ProviderAdapter,
	type SourceFact,
	type Tokens,
} from "../types.ts";

const invalid = (message: string) => new ConnectorError("error", message);
const reconnect = () =>
	new ConnectorError(
		"needs_reconnect",
		"Reconnect Shopify to grant access to this store.",
	);
const required = (key: string) => {
	const value = process.env[key];
	if (!value) {
		throw invalid(
			"Shopify is not configured. Contact your workspace administrator.",
		);
	}
	return value;
};

export function normalizeShopDomain(input: string) {
	const shop = input.trim().toLowerCase();
	if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.myshopify\.com$/.test(shop)) {
		throw invalid(
			"Enter the store's permanent domain, such as example.myshopify.com.",
		);
	}
	return shop;
}

function requiredScopes() {
	return [
		"read_orders",
		"read_products",
		...(process.env.SHOPIFY_READ_ALL_ORDERS === "true"
			? ["read_all_orders"]
			: []),
	];
}

function signature(data: string | Uint8Array) {
	return createHmac("sha256", required("SHOPIFY_CLIENT_SECRET"))
		.update(data)
		.digest();
}

const webhookBodyLimit = 4 * 1024 * 1024;

export function verifyShopifyWebhook(raw: Uint8Array, hmac: string) {
	if (!/^[A-Za-z0-9+/]{43}=$/.test(hmac)) {
		return false;
	}
	const expected = signature(raw);
	const actual = Buffer.from(hmac, "base64");
	return (
		expected.length === actual.length && timingSafeEqual(expected, actual)
	);
}

function verifyCallback(params: URLSearchParams) {
	const hmac = params.get("hmac");
	if (!hmac || !/^[0-9a-f]{64}$/.test(hmac)) {
		return false;
	}
	const fields = [...params.entries()];
	if (new Set(fields.map(([key]) => key)).size !== fields.length) {
		return false;
	}
	if (
		fields.some(
			([key, value]) =>
				!/^[a-zA-Z0-9_]+$/.test(key) || value.includes("&"),
		)
	) {
		return false;
	}
	const message = fields
		.filter(([key]) => key !== "hmac")
		.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
		.map(([key, value]) => `${key}=${value}`)
		.join("&");
	return timingSafeEqual(signature(message), Buffer.from(hmac, "hex"));
}

async function exchange(
	shop: string,
	fields: Record<string, string>,
	previous?: Tokens,
): Promise<Tokens> {
	const res = await providerFetch(
		`https://${normalizeShopDomain(shop)}/admin/oauth/access_token`,
		{
			method: "POST",
			body: new URLSearchParams({
				client_id: required("SHOPIFY_CLIENT_ID"),
				client_secret: required("SHOPIFY_CLIENT_SECRET"),
				...fields,
			}),
		},
	);
	if ([400, 401, 403].includes(res.status)) {
		throw reconnect();
	}
	if (!res.ok) {
		throw invalid("Shopify could not complete authorization. Try again.");
	}
	const data = z
		.object({
			access_token: z.string().min(1),
			refresh_token: z.string().min(1),
			expires_in: z.number().int().positive(),
			scope: z.string().optional(),
		})
		.safeParse(await res.json());
	if (!data.success) {
		throw invalid("Shopify did not return expiring offline credentials.");
	}
	const scopes =
		data.data.scope?.split(",").map((s) => s.trim()) ??
		previous?.scopes ??
		[];
	if (!requiredScopes().every((s) => scopes.includes(s))) {
		throw reconnect();
	}
	return {
		accessToken: data.data.access_token,
		refreshToken: data.data.refresh_token,
		expiresAt: new Date(Date.now() + data.data.expires_in * 1000),
		scopes,
	};
}

async function query<T>(
	shop: string,
	token: string,
	document: string,
	variables: Record<string, unknown>,
	schema: z.ZodType<T>,
): Promise<T> {
	const version = process.env.SHOPIFY_API_VERSION ?? "2026-10";
	if (!/^20\d\d-(01|04|07|10)$/.test(version)) {
		throw invalid("Configure a valid Shopify Admin API version.");
	}
	const url = `https://${normalizeShopDomain(shop)}/admin/api/${version}/graphql.json`;
	for (let attempt = 0; ; attempt++) {
		const response = await providerFetch(
			url,
			{
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					"X-Shopify-Access-Token": token,
				},
				body: JSON.stringify({ query: document, variables }),
			},
			true,
		);
		if ([401, 403, 404].includes(response.status)) {
			throw reconnect();
		}
		if (!response.ok) {
			throw invalid(
				"Shopify could not read the store. Try syncing again.",
			);
		}
		const payload = await response.json();
		const codes: unknown[] = Array.isArray(payload.errors)
			? payload.errors.flatMap(
					(error: {
						extensions?: { code?: string };
						path?: unknown[];
					}) => {
						const code = error?.extensions?.code;
						// An optional unit cost may be withheld from staff with granular product permissions.
						if (
							code === "ACCESS_DENIED" &&
							error.path?.[error.path.length - 1] === "unitCost"
						) {
							return [];
						}
						return [code];
					},
				)
			: [];
		if (
			codes.some((code) =>
				["ACCESS_DENIED", "UNAUTHORIZED"].includes(String(code)),
			)
		) {
			throw reconnect();
		}
		if (codes.includes("THROTTLED") && attempt < 4) {
			const budget = payload.extensions?.cost;
			const delay =
				(budget?.requestedQueryCost -
					budget?.throttleStatus?.currentlyAvailable) /
				budget?.throttleStatus?.restoreRate;
			const seconds = Number.isFinite(delay)
				? Math.max(delay, 1)
				: 2 ** attempt;
			await new Promise((resolve) =>
				setTimeout(resolve, Math.min(10, seconds) * 1000),
			);
			continue;
		}
		if (codes.length) {
			throw invalid(
				"Shopify could not read the requested order fields. Check app permissions and retry.",
			);
		}
		const data = schema.safeParse(payload.data);
		if (!data.success) {
			throw invalid(
				"Shopify returned incomplete report data. Try syncing again.",
			);
		}
		return data.data;
	}
}

const pageInfo = z.object({
	hasNextPage: z.boolean(),
	endCursor: z.string().nullable(),
});
const page = <T extends z.ZodType>(node: T) =>
	z.object({ pageInfo, nodes: z.array(node) });
const money = z.object({ amount: z.string(), currencyCode: z.string() });
const shopMoney = z.object({ shopMoney: money });
const line = z.object({
	quantity: z.number().int().nonnegative(),
	isGiftCard: z.boolean(),
	taxLines: z.array(z.object({ priceSet: shopMoney })),
	variant: z
		.object({ inventoryItem: z.object({ unitCost: money.nullable() }) })
		.nullable(),
});
const visit = z.object({
	landingPage: z.string().nullable(),
	utmParameters: z
		.object({
			source: z.string().nullable(),
			medium: z.string().nullish(),
			campaign: z.string().nullable(),
		})
		.nullable(),
});
const orderSchema = z.object({
	id: z.string(),
	processedAt: z.iso.datetime({ offset: true }),
	test: z.boolean(),
	displayFinancialStatus: z.string().nullable(),
	taxesIncluded: z.boolean(),
	currencyCode: z.string(),
	subtotalPriceSet: shopMoney.nullable(),
	transactions: z.array(
		z.object({
			kind: z.string(),
			status: z.string(),
			processedAt: z.iso.datetime({ offset: true }).nullable(),
		}),
	),
	extraCosts: z.object({ type: z.string(), value: z.string() }).nullable(),
	lineItems: page(line),
	refunds: z.array(z.object({ id: z.string() })),
	customerJourneySummary: z
		.object({ firstVisit: visit.nullable(), lastVisit: visit.nullable() })
		.nullable(),
});
const refundLine = z.object({
	subtotalSet: shopMoney,
	totalTaxSet: shopMoney,
	lineItem: z.object({ isGiftCard: z.boolean() }),
});

const pageFields = "pageInfo { hasNextPage endCursor }";
const moneyFields = "shopMoney { amount currencyCode }";
const lineFields = `quantity isGiftCard taxLines { priceSet { ${moneyFields} } } variant { inventoryItem { unitCost { amount currencyCode } } }`;
const visitFields = "landingPage utmParameters { source medium campaign }";
const ordersQuery = `query ReportOrders($search:String!, $after:String) {
	orders(first:8, after:$after, query:$search, sortKey:UPDATED_AT) {
		${pageFields} nodes {
			id processedAt test currencyCode displayFinancialStatus taxesIncluded
			subtotalPriceSet { ${moneyFields} } transactions { kind status processedAt }
			extraCosts:metafield(namespace:"adstracking",key:"other_variable_costs") {type value}
			refunds { id }
			lineItems(first:8) { ${pageFields} nodes { ${lineFields} } }
			customerJourneySummary { firstVisit { ${visitFields} } lastVisit { ${visitFields} } }
		}
	}
}`;
const linesQuery = `query ReportOrderLines($id:ID!, $after:String!) {
	order(id:$id) { lineItems(first:100, after:$after) { ${pageFields} nodes { ${lineFields} } } }
}`;
const refundsQuery = `query ReportRefundLines($id:ID!, $after:String) {
	node(id:$id) { ... on Refund { refundLineItems(first:100, after:$after) { ${pageFields} nodes {
		subtotalSet { ${moneyFields} } totalTaxSet { ${moneyFields} } lineItem {isGiftCard}
	} } } }
}`;

function nextCursor(info: z.infer<typeof pageInfo>, previous: string | null) {
	if (!info.hasNextPage) {
		return null;
	}
	if (!info.endCursor || info.endCursor === previous) {
		throw invalid("Shopify returned an invalid page cursor.");
	}
	return info.endCursor;
}

function campaignTag(
	journey: z.infer<typeof orderSchema>["customerJourneySummary"],
) {
	for (const session of [journey?.lastVisit, journey?.firstVisit]) {
		if (!session) {
			continue;
		}
		const parsed =
			session.landingPage &&
			URL.canParse(session.landingPage, "https://shop.invalid")
				? new URL(session.landingPage, "https://shop.invalid")
						.searchParams
				: undefined;
		const clean = (value?: string | null) =>
			value?.trim().replaceAll("\0", "").slice(0, 200) || undefined;
		const source =
			clean(session.utmParameters?.source) ??
			clean(parsed?.get("utm_source"));
		const name =
			clean(session.utmParameters?.campaign) ??
			clean(parsed?.get("utm_campaign"));
		const id =
			clean(parsed?.get("utm_id")) ??
			clean(parsed?.get("campaign_id")) ??
			(name && /^\d+$/.test(name) ? name : undefined);
		const campaign = name ?? id;
		if (!source || !campaign) {
			continue;
		}
		const medium =
			clean(session.utmParameters?.medium) ??
			clean(parsed?.get("utm_medium"));
		const { channel, organic } = campaignChannel(source, medium);
		if (organic && !name) {
			continue;
		}
		return {
			channel,
			campaign,
			...(!organic && id ? { campaignId: id } : {}),
		};
	}
	return { channel: "Unattributed", campaign: "Unattributed" };
}

function toMinor(value: z.infer<typeof money>, currency: string) {
	if (value.currencyCode !== currency) {
		throw invalid("Shopify returned inconsistent order currencies.");
	}
	return minorUnits(value.amount, currency);
}

function otherCosts(order: z.infer<typeof orderSchema>) {
	if (order.extraCosts?.type !== "money") {
		return null;
	}
	try {
		const { amount, currency_code } = JSON.parse(order.extraCosts.value);
		if (
			typeof amount === "string" &&
			currency_code === order.currencyCode
		) {
			return minorUnits(amount, currency_code);
		}
	} catch {
		/* An incomplete merchant-supplied cost stays unknown. */
	}
	return null;
}

async function orderFact(
	shop: string,
	token: string,
	order: z.infer<typeof orderSchema>,
): Promise<SourceFact> {
	let paidAt: number | undefined;
	for (const { kind, status, processedAt } of order.transactions) {
		if (
			status === "SUCCESS" &&
			(kind === "SALE" || kind === "CAPTURE") &&
			processedAt
		) {
			paidAt = Math.max(
				paidAt ?? Number.NEGATIVE_INFINITY,
				Date.parse(processedAt),
			);
		}
	}
	const fact: SourceFact = {
		key: order.id,
		date: new Date(paidAt ?? order.processedAt).toISOString().slice(0, 10),
		currency: order.currencyCode,
		...campaignTag(order.customerJourneySummary),
		sales: 0,
		refunds: 0,
		spend: null,
		costs: null,
		orders: 0,
		clicks: 0,
	};
	if (
		order.test ||
		!["PAID", "REFUNDED", "PARTIALLY_REFUNDED"].includes(
			order.displayFinancialStatus ?? "",
		)
	) {
		return fact;
	}
	if (!order.subtotalPriceSet) {
		throw invalid("Shopify did not return the merchandise subtotal.");
	}
	fact.orders = 1;
	fact.sales = toMinor(order.subtotalPriceSet.shopMoney, fact.currency);
	fact.costs = otherCosts(order);
	let lines = order.lineItems;
	let after: string | null = null;
	while (order.taxesIncluded || fact.costs !== null) {
		for (const item of lines.nodes) {
			if (item.isGiftCard) {
				continue;
			}
			if (order.taxesIncluded) {
				for (const tax of item.taxLines) {
					fact.sales -= toMinor(
						tax.priceSet.shopMoney,
						fact.currency,
					);
				}
			}
			const unit = item.variant?.inventoryItem.unitCost;
			if (fact.costs !== null) {
				fact.costs =
					unit?.currencyCode === fact.currency
						? fact.costs +
							item.quantity * toMinor(unit, fact.currency)
						: null;
			}
		}
		after = nextCursor(lines.pageInfo, after);
		if (!after || (!order.taxesIncluded && fact.costs === null)) {
			break;
		}
		const data = await query(
			shop,
			token,
			linesQuery,
			{ id: order.id, after },
			z.object({ order: z.object({ lineItems: page(line) }) }),
		);
		lines = data.order.lineItems;
	}
	for (const refund of order.refunds) {
		let cursor: string | null = null;
		do {
			const data = await query(
				shop,
				token,
				refundsQuery,
				{ id: refund.id, after: cursor },
				z.object({
					node: z.object({ refundLineItems: page(refundLine) }),
				}),
			);
			for (const item of data.node.refundLineItems.nodes) {
				if (item.lineItem.isGiftCard) {
					continue;
				}
				fact.refunds += toMinor(
					item.subtotalSet.shopMoney,
					fact.currency,
				);
				if (order.taxesIncluded) {
					fact.refunds -= toMinor(
						item.totalTaxSet.shopMoney,
						fact.currency,
					);
				}
			}
			cursor = nextCursor(data.node.refundLineItems.pageInfo, cursor);
		} while (cursor);
	}
	if (
		![fact.sales, fact.refunds, fact.costs ?? 0].every(
			(n) => Number.isSafeInteger(n) && n >= 0,
		)
	) {
		throw invalid("An order amount exceeds the supported range.");
	}
	return fact;
}

export const shopify: ProviderAdapter = {
	id: "shopify",
	setup: {
		requiredEnv: [
			"SHOPIFY_CLIENT_ID",
			"SHOPIFY_CLIENT_SECRET",
			"SHOPIFY_REDIRECT_URI",
		],
		access: "Requires Shopify order and product read access.",
	},
	kind: "orders",
	async receiveWebhook(request) {
		if (!process.env.SHOPIFY_CLIENT_SECRET) {
			return new Response(null, { status: 503 });
		}
		const signature = request.headers.get("x-shopify-hmac-sha256");
		if (!signature) {
			return new Response(null, { status: 401 });
		}
		let shop: string;
		try {
			shop = normalizeShopDomain(
				request.headers.get("x-shopify-shop-domain") ?? "",
			);
		} catch {
			return new Response(null, { status: 400 });
		}
		const reader = request.body?.getReader();
		if (!reader) {
			return new Response(null, { status: 400 });
		}
		const chunks: Uint8Array[] = [];
		let length = 0;
		for (;;) {
			const { done, value } = await reader.read();
			if (done) {
				break;
			}
			length += value.byteLength;
			if (length > webhookBodyLimit) {
				await reader.cancel();
				return new Response(null, { status: 413 });
			}
			chunks.push(value);
		}
		const raw = Buffer.concat(chunks, length);
		if (!verifyShopifyWebhook(raw, signature)) {
			return new Response(null, { status: 401 });
		}
		const topic = request.headers.get("x-shopify-topic");
		if (topic !== "orders/create" && topic !== "refunds/create") {
			return new Response(null, { status: 204 });
		}
		return { externalAccountId: shop };
	},
	getAuthUrl(ctx) {
		const url = new URL(
			`https://${normalizeShopDomain(ctx.shop ?? "")}/admin/oauth/authorize`,
		);
		url.search = new URLSearchParams({
			client_id: required("SHOPIFY_CLIENT_ID"),
			scope: requiredScopes().join(","),
			redirect_uri: required("SHOPIFY_REDIRECT_URI"),
			state: ctx.state,
		}).toString();
		return url.toString();
	},
	async handleCallback(params, ctx) {
		const shop = normalizeShopDomain(params.get("shop") ?? "");
		if (
			shop !== ctx.shop ||
			!verifyCallback(params) ||
			params.get("state") !== ctx.state
		) {
			throw invalid(
				"Shopify authorization could not be verified. Connect again.",
			);
		}
		const code = params.get("code");
		if (!code) {
			throw invalid(
				"Shopify access was declined. You can connect again at any time.",
			);
		}
		const tokens = await exchange(shop, { code, expiring: "1" });
		const data = await query(
			shop,
			tokens.accessToken,
			"query ConnectionShop { shop { name myshopifyDomain } }",
			{},
			z.object({
				shop: z.object({
					name: z.string().trim().min(1).max(255),
					myshopifyDomain: z.string(),
				}),
			}),
		);
		if (normalizeShopDomain(data.shop.myshopifyDomain) !== shop) {
			throw invalid("Shopify returned a different store. Connect again.");
		}
		return { tokens, accounts: [{ id: shop, name: data.shop.name }] };
	},
	async refreshToken(account, tokens) {
		if (!tokens.refreshToken) {
			throw reconnect();
		}
		return exchange(
			account.id,
			{ grant_type: "refresh_token", refresh_token: tokens.refreshToken },
			tokens,
		);
	},
	async *fetchData(account, tokens, range) {
		const shop = normalizeShopDomain(account.id);
		const since = new Date(range.since).toISOString();
		const until = new Date(range.until).toISOString();
		const search = `updated_at:>='${since}' updated_at:<='${until}'`;
		let after: string | null = null;
		do {
			const data = await query(
				shop,
				tokens.accessToken,
				ordersQuery,
				{ search, after },
				z.object({ orders: page(orderSchema) }),
			);
			const rows: SourceFact[] = [];
			for (const order of data.orders.nodes) {
				const row = await orderFact(shop, tokens.accessToken, order);
				if (
					!range.initial ||
					(row.date >= (range.backfillSince ?? since).slice(0, 10) &&
						row.date <= until.slice(0, 10))
				) {
					rows.push(row);
				}
			}
			yield rows;
			after = nextCursor(data.orders.pageInfo, after);
		} while (after);
	},
};
