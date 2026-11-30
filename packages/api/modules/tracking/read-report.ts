import {
	type CampaignReportScope,
	type Prisma,
	readCampaignReport,
	readWorkspaceCostSettings,
} from "@repo/database";
import { readConnectedReport } from "../connections/read-report";
import { computeAttribution } from "./attribution/compute";
import { attributionInput } from "./attribution/model";
import { applyWorkspaceCosts } from "./workspace-costs";

export async function readWorkspaceReport(
	tx: Prisma.TransactionClient,
	scope: CampaignReportScope,
	source: "connected" | "import" = "import",
) {
	const report =
		source === "connected"
			? await readConnectedReport(tx, scope)
			: await readCampaignReport(tx, scope);
	const costSettings = await readWorkspaceCostSettings(tx, scope);
	return { ...report, costSettings };
}

export function resolveWorkspaceReport(
	report: Awaited<ReturnType<typeof readWorkspaceReport>>,
) {
	const source =
		report.attributionSource === null
			? null
			: attributionInput.parse(report.attributionSource);
	const attribution = source === null ? null : computeAttribution(source);
	return {
		...report,
		rows: applyWorkspaceCosts(
			report.rows,
			report.costSettings,
			source && attribution ? { source, result: attribution } : undefined,
		),
		attributionSource: source,
		attribution,
	};
}
