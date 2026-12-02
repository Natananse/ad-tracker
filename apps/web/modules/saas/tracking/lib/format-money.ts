const currencyFormats = new Map<
	string,
	{ formatter: Intl.NumberFormat; places: number }
>();

export function currencyFormat(currency: string, locale: string) {
	const key = `${currency}/${locale}`;
	let format = currencyFormats.get(key);
	if (!format) {
		const formatter = new Intl.NumberFormat(locale, {
			style: "currency",
			currency,
		});
		format = {
			formatter,
			places: formatter.resolvedOptions().maximumFractionDigits ?? 0,
		};
		currencyFormats.set(key, format);
	}
	return format;
}

export function decimalAmount(minor: number, places: number) {
	const digits = Math.abs(minor)
		.toString()
		.padStart(places + 1, "0");
	const amount = places
		? `${digits.slice(0, -places)}.${digits.slice(-places)}`
		: digits;
	return `${minor < 0 ? "-" : ""}${amount}` as `${number}`;
}

export function formatMoney(minor: number, currency: string, locale: string) {
	const { formatter, places } = currencyFormat(currency, locale);
	return formatter.format(decimalAmount(minor, places));
}
