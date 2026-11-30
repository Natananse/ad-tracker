import { timingSafeEqual } from "node:crypto";
import { syncDueConnections } from "@repo/api/modules/connections/sync";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(request: Request) {
	const secret = process.env.CRON_SECRET;
	if (!secret || secret.length < 32) {
		return new Response(null, { status: 503 });
	}
	const actual = Buffer.from(request.headers.get("authorization") ?? "");
	const expected = Buffer.from(`Bearer ${secret}`);
	if (
		actual.length !== expected.length ||
		!timingSafeEqual(actual, expected)
	) {
		return new Response(null, { status: 401 });
	}
	const processed = await syncDueConnections();
	return Response.json(
		{ processed },
		{ headers: { "Cache-Control": "no-store" } },
	);
}
