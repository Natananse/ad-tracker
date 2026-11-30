export const providerNames: Record<string, string> = {
	shopify: "Shopify",
	meta: "Meta Ads",
	linkedin: "LinkedIn Ads",
	"google-ads": "Google Ads",
	"tiktok-ads": "TikTok Ads",
	stripe: "Stripe",
	woocommerce: "WooCommerce",
};
export function providerName(id: string) {
	return Object.hasOwn(providerNames, id)
		? providerNames[id]
		: id.replace(/[-_]/g, " ");
}

const statusLabels = {
	active: "Connected",
	syncing: "Syncing",
	needs_reconnect: "Needs reconnect",
	error: "Error",
};

export type ConnectionStatus = keyof typeof statusLabels;

export function connectionStatusLabel(status: string) {
	return Object.hasOwn(statusLabels, status)
		? statusLabels[status as ConnectionStatus]
		: "Unknown";
}
