import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export const STATE_TTL_SECONDS = 10 * 60;

// The browser and provider receive the nonce. Only its digest is stored on the server.
export function newState() {
	return randomBytes(32).toString("base64url");
}

export function stateId(nonce: string, sessionId: string) {
	return createHash("sha256")
		.update(JSON.stringify([nonce, sessionId]), "utf8")
		.digest("hex");
}

export function validNonce(value: string | undefined | null): value is string {
	return typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value);
}

export function stateMatchesCookie(
	received: string | null,
	cookie: string | undefined,
) {
	return (
		validNonce(received) &&
		validNonce(cookie) &&
		timingSafeEqual(Buffer.from(received), Buffer.from(cookie))
	);
}

export function stateIsUsable(
	state: {
		userId: string;
		provider: string;
		expiresAt: Date;
		consumedAt: Date | null;
	} | null,
	userId: string,
	provider: string,
	now = new Date(),
) {
	return (
		state !== null &&
		state.userId === userId &&
		state.provider === provider &&
		state.consumedAt === null &&
		state.expiresAt > now
	);
}
