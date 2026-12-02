import { config } from "@repo/config";
import { SessionProvider } from "@saas/auth/components/SessionProvider";
import { sessionQueryKey } from "@saas/auth/lib/api";
import { getOrganizationList, getSession } from "@saas/auth/lib/server";
import { ActiveOrganizationProvider } from "@saas/organizations/components/ActiveOrganizationProvider";
import { organizationListQueryKey } from "@saas/organizations/lib/api";
import { getPurchases } from "@saas/payments/lib/server";
import { ConfirmationAlertProvider } from "@saas/shared/components/ConfirmationAlertProvider";
import { Document } from "@shared/components/Document";
import { orpc } from "@shared/lib/orpc-query-utils";
import { getServerQueryClient } from "@shared/lib/server";
import { dehydrate, HydrationBoundary } from "@tanstack/react-query";
import { redirect } from "next/navigation";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getMessages } from "next-intl/server";
import { NuqsAdapter } from "nuqs/adapters/next/app";
import type { PropsWithChildren } from "react";

export default async function SaaSLayout({ children }: PropsWithChildren) {
	const [locale, messages, session] = await Promise.all([
		getLocale(),
		getMessages(),
		getSession(),
	]);

	if (!session) {
		redirect("/auth/login");
	}

	const queryClient = getServerQueryClient();

	queryClient.setQueryData(sessionQueryKey, session);
	await Promise.all([
		config.organizations.enable &&
			queryClient.prefetchQuery({
				queryKey: organizationListQueryKey,
				queryFn: getOrganizationList,
			}),
		config.users.enableBilling &&
			queryClient.prefetchQuery({
				queryKey: orpc.payments.listPurchases.queryKey({ input: {} }),
				queryFn: async () => ({ purchases: await getPurchases() }),
			}),
	]);

	return (
		<Document locale={locale}>
			<NextIntlClientProvider messages={messages}>
				<NuqsAdapter>
					<HydrationBoundary state={dehydrate(queryClient)}>
						<SessionProvider>
							<ActiveOrganizationProvider>
								<ConfirmationAlertProvider>
									{children}
								</ConfirmationAlertProvider>
							</ActiveOrganizationProvider>
						</SessionProvider>
					</HydrationBoundary>
				</NuqsAdapter>
			</NextIntlClientProvider>
		</Document>
	);
}
