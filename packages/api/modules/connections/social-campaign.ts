export const socialSources = {
	linkedin: "LinkedIn",
	facebook: "Facebook",
	instagram: "Instagram",
	tiktok: "TikTok",
	telegram: "Telegram",
	whatsapp: "WhatsApp",
	other: "Other",
} as const;

const sourceNames = new Map<string, string>(Object.entries(socialSources));

function slug(value: string) {
	return value
		.normalize("NFKC")
		.trim()
		.toLowerCase()
		.replace(/[^\p{L}\p{N}\p{M}]+/gu, "-")
		.replace(/^-+|-+$/g, "");
}

export function createTrackingLink(
	destination: string,
	source: string,
	campaign: string,
) {
	const url = URL.canParse(destination) ? new URL(destination) : null;
	if (
		!url ||
		!["https:", "http:"].includes(url.protocol) ||
		url.username ||
		url.password
	) {
		throw new Error(
			"Enter a full http or https landing-page URL without sign-in details.",
		);
	}
	const campaignTag = slug(campaign);
	const sourceTag = slug(source);
	if (!sourceTag || sourceTag.length > 80) {
		throw new Error(
			"Enter a source name of up to 80 characters containing letters or numbers.",
		);
	}
	if (!campaignTag || campaignTag.length > 200) {
		throw new Error(
			"Enter a campaign name of up to 200 characters containing letters or numbers.",
		);
	}
	url.searchParams.set("utm_source", sourceTag);
	url.searchParams.set("utm_medium", "organic_social");
	url.searchParams.set("utm_campaign", campaignTag);
	return url.href;
}

export function campaignChannel(source: string, medium?: string) {
	const key = source.toLowerCase().replace(/[ _-]+/g, "-");
	const normalizedMedium = medium?.toLowerCase().replace(/[ _-]+/g, "-");
	if (
		normalizedMedium === "organic-social" ||
		normalizedMedium === "organic" ||
		normalizedMedium === "social"
	) {
		const name = sourceNames.get(key) ?? source;
		return {
			channel: `${name.slice(0, 180)} (organic social)`,
			organic: true,
		};
	}
	const paid =
		/^(?:paid|paid-social|social-paid|paid-search|cpc|ppc|cpm|display)$/.test(
			normalizedMedium ?? "",
		);
	const meta =
		/^(facebook(?:\.com)?|instagram(?:\.com)?|fb|ig|meta(?:-ads)?|messenger|audience-network)$/.test(
			key,
		);
	if (meta) {
		return { channel: "Meta Ads", organic: false };
	}
	for (const [id, label] of [
		["linkedin", "LinkedIn Ads"],
		["google", "Google Ads"],
		["tiktok", "TikTok Ads"],
	]) {
		if (
			(paid && key === id) ||
			((!medium || paid) && key === `${id}-ads`)
		) {
			return { channel: label, organic: false };
		}
	}
	// A source name with an unrelated medium must not alias a paid channel.
	return {
		channel:
			medium && /^(linkedin|google|tiktok)-ads$/.test(key)
				? `${source.slice(0, 120)} (${medium.slice(0, 70)})`
				: source,
		organic: false,
	};
}
