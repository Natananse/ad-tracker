"use client";

import { config } from "@repo/config";
import { NavBar } from "@saas/shared/components/NavBar";
import { type PropsWithChildren, useEffect, useState } from "react";
import styles from "./AppShell.module.scss";

export function AppWrapper({ children }: PropsWithChildren) {
	const [collapsed, setCollapsed] = useState(false);

	useEffect(() => {
		setCollapsed(localStorage.getItem("sidebar-collapsed") === "true");
	}, []);

	function toggleSidebar() {
		const next = !collapsed;
		setCollapsed(next);
		localStorage.setItem("sidebar-collapsed", String(next));
	}

	return (
		<div
			className={styles.shell}
			data-sidebar={config.ui.saas.useSidebarLayout}
		>
			<NavBar collapsed={collapsed} onToggle={toggleSidebar} />
			<main className={styles.main}>
				<div className={styles.content}>{children}</div>
			</main>
		</div>
	);
}
