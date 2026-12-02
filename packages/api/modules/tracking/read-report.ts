import {
	type CampaignReportScope,
	type Prisma,
	readCampaignReport,
	readWorkspaceCostSettings,
} from "@repo/database";
import {
	readConnectedSources,
	type ReportAccount,
	resolveConnectedReport,
} from "../connections/read-report";
import { computeAttribution } from "./attribution/compute";
import { attributionInput } from "./attribution/model";
import { applyWorkspaceCosts } from "./workspace-costs";

export async function readWorkspaceReport(
	tx: Prisma.TransactionClient,
	scope: CampaignReportScope,
	source: "connected" | "import" = "import",
	knownAccounts?: ReportAccount[],
) {
	const report =
		source === "connected"
			? await readConnectedSources(tx, scope, knownAccounts)
			: await readCampaignReport(tx, scope);
	const costSettings = await readWorkspaceCostSettings(tx, scope);
	return { report, costSettings };
}

export function resolveWorkspaceReport({
	report: saved,
	costSettings,
}: Awaited<ReturnType<typeof readWorkspaceReport>>) {
	const report = "days" in saved ? resolveConnectedReport(saved) : saved;
	const source =
		report.attributionSource === null
			? null
			: attributionInput.parse(report.attributionSource);
	const attribution = source === null ? null : computeAttribution(source);
	return {
		...report,
		costSettings,
		rows: applyWorkspaceCosts(
			report.rows,
			costSettings,
			source && attribution ? { source, result: attribution } : undefined,
		),
		attributionSource: source,
		attribution,
	};
}
