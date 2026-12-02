import { getUserLocale } from "@i18n/lib/locale-cookie";
import { routing } from "@i18n/routing";
import { config } from "@repo/config";
import { getMessagesForLocale } from "@repo/i18n";
import { getRequestConfig } from "next-intl/server";

export default getRequestConfig(async (request) => {
	let locale: string = routing.defaultLocale;
	if (config.i18n.enabled) {
		const requested =
			(await request.requestLocale) || (await getUserLocale());
		if (routing.locales.includes(requested)) {
			locale = requested;
		}
	}

	return {
		locale,
		messages: await getMessagesForLocale(locale),
	};
});
