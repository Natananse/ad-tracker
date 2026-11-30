/** Provider amounts are decimal strings; avoid floating point arithmetic before rounding. */
export function minorUnits(amount: string, currency: string): number {
	const match = /^(\d+)(?:\.(\d+))?$/.exec(amount);
	if (!match || amount.length > 40 || !/^[A-Z]{3}$/.test(currency)) {
		throw new Error("Invalid currency amount.");
	}
	const digits =
		new Intl.NumberFormat("en", {
			style: "currency",
			currency,
		}).resolvedOptions().maximumFractionDigits ?? 2;
	const fraction = match[2] ?? "";
	const whole = BigInt(match[1] + "0".repeat(digits));
	const cents = BigInt(fraction.padEnd(digits, "0").slice(0, digits) || "0");
	const rounded = Number(
		whole +
			cents +
			(Number(fraction[digits] ?? 0) >= 5 ? BigInt(1) : BigInt(0)),
	);
	if (!Number.isSafeInteger(rounded)) {
		throw new Error("Amount exceeds the report range.");
	}
	return rounded;
}
