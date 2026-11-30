import { registeredProviders } from "./registered-providers";
import type { ProviderAdapter } from "./types";

const adapters = new Map<string, ProviderAdapter>();
for (const adapter of registeredProviders) {
	if (adapters.has(adapter.id)) {
		throw new Error("Duplicate connection provider.");
	}
	adapters.set(adapter.id, adapter);
}

export function getAdapter(id: string) {
	return adapters.get(id);
}

export function listAdapters() {
	return [...adapters.values()];
}

export function listProviders() {
	return [...adapters.keys()];
}
