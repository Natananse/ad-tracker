import { config } from "@repo/config";
import React from "react";

export function Logo() {
	return (
		<strong className="text-xl font-bold tracking-tight">
			{config.appName}
		</strong>
	);
}
