import { getActiveOrganization, getSession } from "@saas/auth/lib/server";
import { Dashboard } from "@saas/dashboard";
import { notFound, redirect } from "next/navigation";

export const metadata = { title: "Dashboard" };

export default async function OrganizationPage({
	params,
	searchParams,
}: {
	params: Promise<{ organizationSlug: string }>;
	searchParams: Promise<{
		example?: string | string[];
		period?: string | string[];
		currency?: string | string[];
	}>;
}) {
	const [{ organizationSlug }, { period, currency, example }] =
		await Promise.all([params, searchParams]);
	const [session, organization] = await Promise.all([
		getSession(),
		getActiveOrganization(organizationSlug),
	]);
	if (!session) {
		redirect("/auth/login");
	}
	if (!organization) {
		notFound();
	}
	return (
		<Dashboard
			example={example === "1"}
			organizationId={organization.id}
			organizationSlug={organizationSlug}
			organizationName={organization.name}
			period={typeof period === "string" ? period : undefined}
			currency={typeof currency === "string" ? currency : undefined}
		/>
	);
}
