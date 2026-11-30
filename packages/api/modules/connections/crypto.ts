import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

function encryptionKey() {
	const encoded = process.env.CONNECTIONS_ENCRYPTION_KEY ?? "";
	const key = Buffer.from(encoded, "base64");
	if (key.length !== 32 || key.toString("base64") !== encoded) {
		throw new Error(
			"Configure CONNECTIONS_ENCRYPTION_KEY with 32 base64-encoded random bytes.",
		);
	}
	return key;
}

export function checkEncryptionConfiguration() {
	encryptionKey();
}

export function tokenContext(
	workspaceId: string,
	provider: string,
	externalAccountId: string,
	kind: "access" | "refresh",
) {
	return JSON.stringify([
		"connection-token",
		workspaceId,
		provider,
		externalAccountId,
		kind,
	]);
}

export function seal(value: string, context: string) {
	const iv = randomBytes(12);
	const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
	cipher.setAAD(Buffer.from(context, "utf8"));
	const ciphertext = Buffer.concat([
		cipher.update(value, "utf8"),
		cipher.final(),
	]);
	return [
		"v1",
		iv.toString("base64url"),
		ciphertext.toString("base64url"),
		cipher.getAuthTag().toString("base64url"),
	].join(".");
}

export function unseal(value: string, context: string) {
	const key = encryptionKey();
	const [version, iv, ciphertext, tag, ...extra] = value.split(".");
	if (
		version !== "v1" ||
		extra.length ||
		!iv ||
		!tag ||
		ciphertext === undefined ||
		!/^[A-Za-z0-9_-]{16}$/.test(iv) ||
		!/^[A-Za-z0-9_-]{22}$/.test(tag) ||
		!/^[A-Za-z0-9_-]*$/.test(ciphertext)
	) {
		throw new Error("Invalid encrypted connection credential.");
	}
	const ivBytes = Buffer.from(iv, "base64url");
	const cipherBytes = Buffer.from(ciphertext, "base64url");
	const tagBytes = Buffer.from(tag, "base64url");
	if (
		ivBytes.toString("base64url") !== iv ||
		cipherBytes.toString("base64url") !== ciphertext ||
		tagBytes.toString("base64url") !== tag
	) {
		throw new Error("Invalid encrypted connection credential.");
	}
	try {
		const decipher = createDecipheriv("aes-256-gcm", key, ivBytes, {
			authTagLength: 16,
		});
		decipher.setAAD(Buffer.from(context, "utf8"));
		decipher.setAuthTag(tagBytes);
		return Buffer.concat([
			decipher.update(cipherBytes),
			decipher.final(),
		]).toString("utf8");
	} catch {
		throw new Error("Invalid encrypted connection credential.");
	}
}
