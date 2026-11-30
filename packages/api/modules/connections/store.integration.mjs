import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import test from "node:test";
import { publishWindow } from "./store.ts";

const url = process.env.CONNECTIONS_TEST_DATABASE_URL;
test("a repeated sync, corrected order, moved date, tombstone, and deleted ad update daily facts atomically", {
	skip: !url,
}, async () => {
	const require = createRequire(
		new URL("../../../database/package.json", import.meta.url),
	);
	const { PrismaClient } = require("@prisma/client");
	const db = new PrismaClient({ datasourceUrl: url });
	const id = randomUUID();
	try {
		await db.user.create({
			data: {
				id,
				email: `${id}@example.invalid`,
				name: "Connector test",
				emailVerified: true,
				createdAt: new Date(),
				updatedAt: new Date(),
			},
		});
		const connection = await db.connection.create({
			data: {
				provider: "fixture",
				userId: id,
				workspaceId: `user:${id}`,
				externalAccountId: "store",
				accountName: "test",
				encryptedAccessToken: "test",
				scopes: [],
			},
		});
		const cid = connection.id;
		const range = {
			since: "2026-11-01T00:00:00Z",
			until: "2026-11-30T23:59:59Z",
			initial: true,
		};
		const base = {
			key: "one",
			date: "2026-11-20",
			channel: "Meta Ads",
			campaign: "Winter",
			currency: "USD",
			sales: 5000,
			refunds: 0,
			spend: null,
			costs: null,
			orders: 1,
			clicks: 0,
		};
		async function save(kind, rows) {
			const lease = randomUUID();
			await db.$transaction(async (tx) => {
				if (rows.length) {
					await tx.connectionSyncPage.create({
						data: { connectionId: cid, lease, rows },
					});
				}
				await publishWindow(tx, cid, lease, kind, range);
			});
		}
		const days = () =>
			db.connectionDay.findMany({ where: { connectionId: cid } });
		await save("orders", [base]);
		await save("orders", [base]);
		assert.equal((await days())[0].sales, 5000n);
		await save("orders", [
			{ ...base, date: "2026-11-21", campaign: "Spring", refunds: 1000 },
		]);
		assert.equal((await days()).length, 1);
		assert.equal((await days())[0].refunds, 1000n);
		assert.equal((await days())[0].date, "2026-11-21");
		await save("orders", [{ ...base, orders: 0, sales: 0 }]);
		assert.equal((await days()).length, 0);
		await save("ads", [
			{
				...base,
				key: "2026-11-20:101",
				campaignId: "101",
				sales: 0,
				orders: 0,
				costs: 0,
				spend: 123,
				clicks: 42,
			},
		]);
		assert.equal((await days())[0].clicks, 42n);
		await save("ads", []);
		assert.equal((await days()).length, 0);
	} finally {
		await db.user.deleteMany({ where: { id } });
		await db.$disconnect();
	}
});
