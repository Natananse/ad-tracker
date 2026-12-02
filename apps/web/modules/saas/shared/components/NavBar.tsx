"use client";

import { config } from "@repo/config";
import { useSession } from "@saas/auth/hooks/use-session";
import { OrganizationSelect } from "@saas/organizations/components/OrganizationSelect";
import { UserMenu } from "@saas/shared/components/UserMenu";
import { Logo } from "@shared/components/Logo";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@ui/components/dropdown-menu";
import {
	BotMessageSquareIcon,
	ChartColumnIcon,
	LayoutDashboardIcon,
	MenuIcon,
	PanelLeftCloseIcon,
	PanelLeftOpenIcon,
	SettingsIcon,
	ShieldCheckIcon,
	UserCogIcon,
} from "lucide-react";
import Link from "next/link";
import { useParams, usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import styles from "./AppShell.module.scss";

export function NavBar({
	collapsed,
	onToggle,
}: {
	collapsed: boolean;
	onToggle: () => void;
}) {
	const t = useTranslations("app.menu");
	const pathname = usePathname();
	const { organizationSlug } = useParams<{ organizationSlug?: string }>();
	const { user } = useSession();
	const rail = config.ui.saas.useSidebarLayout;
	const compact = rail && collapsed;
	const base = organizationSlug
		? `/app/${encodeURIComponent(organizationSlug)}`
		: "/app";
	const report = `${base}/reports/campaigns`;

	const items = [
		{ href: base, label: t("dashboard"), icon: LayoutDashboardIcon },
		{ href: report, label: t("campaignReport"), icon: ChartColumnIcon },
		{
			href: `${base}/chatbot`,
			label: t("aiChatbot"),
			icon: BotMessageSquareIcon,
		},
		...(organizationSlug && !config.organizations.hideOrganization
			? [
					{
						href: `${base}/settings`,
						label: t("organizationSettings"),
						icon: SettingsIcon,
					},
				]
			: []),
		{
			href: "/app/settings",
			label: t("accountSettings"),
			icon: UserCogIcon,
		},
		...(user?.role === "admin"
			? [{ href: "/app/admin", label: t("admin"), icon: ShieldCheckIcon }]
			: []),
	];
	const toggleLabel = t(compact ? "expandSidebar" : "collapseSidebar");
	const ToggleIcon = compact ? PanelLeftOpenIcon : PanelLeftCloseIcon;
	const isActive = (href: string) =>
		pathname === href || (href !== base && pathname.startsWith(`${href}/`));

	return (
		<nav
			aria-label={t("workspaceNavigation")}
			className={styles.nav}
			data-layout={rail ? "rail" : "bar"}
			data-collapsed={compact}
		>
			<div className={styles.navInner}>
				<Link
					href={base}
					aria-label={config.appName}
					className={styles.brand}
				>
					<Logo className={styles.wordmark} />
				</Link>

				{config.organizations.enable &&
					!config.organizations.hideOrganization && (
						<OrganizationSelect
							className={styles.workspace}
							isCollapsed={compact}
						/>
					)}

				<ul className={styles.destinations}>
					{items.map(({ href, label, icon: Icon }) => (
						<li
							key={href}
							className={
								href === `${base}/chatbot`
									? styles.subgroup
									: undefined
							}
						>
							<Link
								href={href}
								aria-current={
									isActive(href) ? "page" : undefined
								}
								title={compact ? label : undefined}
								className={styles.destination}
							>
								<Icon
									size={18}
									strokeWidth={1.7}
									aria-hidden="true"
								/>
								<span
									className={compact ? "sr-only" : undefined}
								>
									{label}
								</span>
							</Link>
						</li>
					))}
				</ul>

				<div className={styles.mobileMenu}>
					<DropdownMenu>
						<DropdownMenuTrigger
							aria-label={t("workspaceNavigation")}
							className={styles.menuTrigger}
						>
							<MenuIcon size={20} aria-hidden="true" />
						</DropdownMenuTrigger>
						<DropdownMenuContent align="end">
							{items.map(({ href, label, icon: Icon }) => (
								<DropdownMenuItem key={href} asChild>
									<Link
										href={href}
										aria-current={
											isActive(href) ? "page" : undefined
										}
										className="min-h-10 gap-2.5 aria-[current=page]:font-semibold aria-[current=page]:text-primary"
									>
										<Icon
											className="size-4"
											aria-hidden="true"
										/>
										{label}
									</Link>
								</DropdownMenuItem>
							))}
						</DropdownMenuContent>
					</DropdownMenu>
				</div>

				{rail && (
					<button
						type="button"
						onClick={onToggle}
						aria-label={toggleLabel}
						aria-expanded={!compact}
						title={toggleLabel}
						className={styles.collapse}
					>
						<ToggleIcon size={17} aria-hidden="true" />
						<span className={compact ? "sr-only" : undefined}>
							{toggleLabel}
						</span>
					</button>
				)}

				<div className={styles.account}>
					<UserMenu showUserName={rail && !compact} />
				</div>
			</div>
		</nav>
	);
}
