import { setTimeout as delay } from "node:timers/promises";
import { ConnectorError } from "./types.ts";

/** Only retry read requests and throttled requests. A lost OAuth exchange response may already have consumed its code. */
export async function providerFetch(
	url: string | URL,
	init: RequestInit = {},
	retryRead = false,
): Promise<Response> {
	const safeToRetry =
		retryRead || (init.method ?? "GET").toUpperCase() === "GET";
	for (let attempt = 0; ; attempt++) {
		const signal = AbortSignal.timeout(25_000);
		let response: Response;
		try {
			response = await fetch(url, {
				...init,
				redirect: "error",
				cache: "no-store",
				signal: init.signal
					? AbortSignal.any([init.signal, signal])
					: signal,
			});
		} catch {
			if (attempt < 2 && safeToRetry && !init.signal?.aborted) {
				await delay(500 * 2 ** attempt);
				continue;
			}
			throw new ConnectorError(
				"error",
				"The provider could not be reached. Try syncing again.",
			);
		}
		if (
			attempt >= 2 ||
			!(
				response.status === 429 ||
				(safeToRetry && response.status >= 500)
			)
		) {
			return response;
		}
		const retry = response.headers.get("retry-after");
		const requested =
			retry === null
				? 0
				: /^\d+(\.\d+)?$/.test(retry)
					? Number(retry) * 1000
					: Date.parse(retry) - Date.now();
		if (requested > 15_000) {
			return response;
		}
		await response.body?.cancel();
		await delay(
			Math.max(
				500 * 2 ** attempt,
				Number.isFinite(requested) ? requested : 0,
			),
		);
	}
}
