export interface ProviderAccount {
	id: string;
	name: string;
}

export interface Tokens {
	accessToken: string;
	refreshToken?: string;
	expiresAt?: Date;
	scopes: string[];
}

export interface Authorization {
	tokens: Tokens;
	accounts: ProviderAccount[];
}

export interface OAuthContext {
	state: string;
	shop?: string;
}

/** Inclusive UTC bounds. backfillSince stays fixed across the initial backfill's slices. */
export interface SyncRange {
	since: string;
	until: string;
	initial: boolean;
	backfillSince?: string;
}

/** One replaceable source record, in the reporting currency's integer minor units. */
export interface SourceFact {
	key: string;
	date: string;
	currency: string;
	channel: string;
	campaign: string;
	campaignId?: string;
	sales: number;
	refunds: number;
	spend: number | null;
	costs: number | null;
	orders: number;
	clicks: number;
}

export interface ProviderAdapter {
	id: string;
	kind: "orders" | "ads";
	/** Provider definition of SourceFact.clicks for a paid campaign. */
	clickLabel?: string;
	setup?: {
		requiredEnv: string[];
		reviewEnv?: string;
		access: string;
	};
	/** Verify before acknowledging a delivery or requesting a sync for the named provider account. */
	receiveWebhook?(
		request: Request,
	): Promise<Response | { externalAccountId: string }>;
	getAuthUrl(ctx: OAuthContext): string;
	handleCallback(
		params: URLSearchParams,
		ctx: OAuthContext,
	): Promise<Authorization>;
	/** Check a selected account when the token exchange only returns account IDs. */
	verifyAccount?(account: ProviderAccount, tokens: Tokens): Promise<void>;
	refreshToken(account: ProviderAccount, tokens: Tokens): Promise<Tokens>;
	fetchData(
		account: ProviderAccount,
		tokens: Tokens,
		range: SyncRange,
	): AsyncIterable<SourceFact[]>;
}

export class ConnectorError extends Error {
	readonly code: "error" | "needs_reconnect" | "setup_required";

	constructor(code: ConnectorError["code"], message: string) {
		super(message);
		this.code = code;
	}
}

export function workspaceKey(
	scope: { userId: string } | { organizationId: string },
) {
	return "userId" in scope
		? `user:${scope.userId}`
		: `org:${scope.organizationId}`;
}
