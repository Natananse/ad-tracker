import { config } from "@repo/config";
import { getOrganizationList, getSession } from "@saas/auth/lib/server";
import { Dashboard } from "@saas/dashboard";
import { redirect } from "next/navigation";

export const metadata = { title: "Dashboard" };

export default async function AppStartPage({
	searchParams,
}: {
	searchParams: Promise<{
		example?: string | string[];
		period?: string | string[];
		currency?: string | string[];
	}>;
}) {
	const session = await getSession();
	if (!session) {
		redirect("/auth/login");
	}

	const params = await searchParams;
	const example = params.example === "1";
	const period =
		typeof params.period === "string" ? params.period : undefined;
	const currency =
		typeof params.currency === "string" ? params.currency : undefined;

	if (
		config.organizations.enable &&
		config.organizations.requireOrganization
	) {
		const organizations = await getOrganizationList();
		const organization =
			organizations.find(
				(org) => org.id === session.session.activeOrganizationId,
			) ?? organizations[0];
		if (!organization) {
			redirect("/new-organization");
		}
		const filters = new URLSearchParams();
		if (example) {
			filters.set("example", "1");
		}
		if (period) {
			filters.set("period", period);
		}
		if (currency) {
			filters.set("currency", currency);
		}
		const path = `/app/${encodeURIComponent(organization.slug)}`;
		redirect(filters.size ? `${path}?${filters}` : path);
	}

	return <Dashboard example={example} period={period} currency={currency} />;
}
