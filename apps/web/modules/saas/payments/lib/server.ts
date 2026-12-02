import "server-only";
import { getPurchasesByUserId } from "@repo/database";
import { getSession } from "@saas/auth/lib/server";
import { orpcClient } from "@shared/lib/orpc-client";
import { cache } from "react";

export const getPurchases = cache(async (organizationId?: string) => {
	if (!organizationId) {
		const session = await getSession();
		if (!session) {
			throw new Error("Sign in to view purchases.");
		}
		return getPurchasesByUserId(session.user.id);
	}
	const { purchases } = await orpcClient.payments.listPurchases({
		organizationId,
	});

	return purchases;
});
