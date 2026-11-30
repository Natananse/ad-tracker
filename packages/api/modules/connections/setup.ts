import { checkEncryptionConfiguration } from "./crypto.ts";
import type { ProviderAdapter } from "./types.ts";

export function providerSetup(adapter: ProviderAdapter) {
	const setup = adapter.setup;
	const missing =
		setup?.requiredEnv.filter((name) => !process.env[name]?.trim()) ?? [];
	try {
		checkEncryptionConfiguration();
	} catch {
		missing.push("CONNECTIONS_ENCRYPTION_KEY");
	}
	const pending =
		setup?.reviewEnv && process.env[setup.reviewEnv] === "pending";
	if (pending) {
		return {
			available: false,
			message: "Platform approval pending.",
			missing,
		};
	}
	if (missing.length) {
		return {
			available: false,
			message: "Developer setup required.",
			missing,
		};
	}
	return { available: true, message: setup?.access ?? "", missing };
}
