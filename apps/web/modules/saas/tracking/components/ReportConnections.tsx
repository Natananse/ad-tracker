"use client";

import {
	queryOptions,
	useMutation,
	useQueryClient,
} from "@tanstack/react-query";
import { Alert } from "@ui/components/alert";
import { Button } from "@ui/components/button";
import { Card } from "@ui/components/card";
import { Input } from "@ui/components/input";
import { useSearchParams } from "next/navigation";
import { useLocale } from "next-intl";
import { useState } from "react";

import {
	type ConnectionStatus,
	connectionStatusLabel,
	providerName,
	providerNames,
} from "../lib/connection-labels";

import { TrackingLinkForm } from "./TrackingLinkForm";

interface PublicConnection {
	id: string;
	provider: string;
	externalAccountId: string;
	accountName: string;
	status: ConnectionStatus;
	lastSyncedAt: string | null;
	lastError: string | null;
}

interface ConnectionsData {
	connections: PublicConnection[];
	canEdit: boolean;
	pendingAccounts: { id: string; name: string }[];
	pendingProvider: string | null;
	providers: string[];
	providerSetup: Record<
		string,
		{ available: boolean; message: string; missing: string[] }
	>;
	shopifyHistoryDays: 60 | 90;
}

function scopedUrl(path: string, organizationId?: string, shop?: string) {
	const query = new URLSearchParams();
	if (organizationId) {
		query.set("organizationId", organizationId);
	}
	if (shop) {
		query.set("shop", shop);
	}
	return query.size ? `${path}?${query}` : path;
}

export function connectionQuery(viewerId: string, organizationId?: string) {
	return queryOptions({
		queryKey: ["connections", viewerId, organizationId ?? null],
		queryFn: async ({ signal }): Promise<ConnectionsData> => {
			const response = await fetch(
				scopedUrl("/api/connections", organizationId),
				{
					signal,
					cache: "no-store",
				},
			);
			if (!response.ok) {
				throw new Error("Connections could not be loaded.");
			}
			return response.json();
		},
		refetchInterval: (query) => {
			const connections = query.state.data?.connections;
			if (
				connections?.some(
					(item) =>
						item.status === "syncing" ||
						(item.status === "active" && !item.lastSyncedAt),
				)
			) {
				return 3000;
			}
			return connections?.length ? 60_000 : false;
		},
	});
}

const callbackMessages: Record<string, string> = {
	connected: "Account connected. The first sync will run automatically.",
	denied: "Access was not granted. Choose Connect to try again.",
	setup_required:
		"Provider setup or platform approval is required. Check the platform settings below.",
	expired: "This connection request expired. Start a new connection.",
	forbidden: "Only a workspace owner or admin can manage connections.",
	error: "The connection could not be completed. Check the account and try again.",
	no_accounts:
		"No accounts were available. Check your account permissions and reconnect.",
};

export function ReportConnections({
	viewerId,
	organizationId,
	data,
	pending,
	failed,
	retry,
	empty,
}: {
	viewerId: string;
	organizationId?: string;
	data: ConnectionsData | undefined;
	pending: boolean;
	failed: boolean;
	retry: () => void;
	empty: boolean;
}) {
	const params = useSearchParams();
	const locale = useLocale();
	const client = useQueryClient();
	const [shop, setShop] = useState("");
	const [showShop, setShowShop] = useState(false);
	const [disconnect, setDisconnect] = useState<string | null>(null);
	const [selectedAccount, setSelectedAccount] = useState("");
	const [notice, setNotice] = useState("");
	const status = params.get("connection") ?? "";
	const registered = data?.providers ?? ["shopify", "meta"];
	const known = Object.keys(providerNames);
	const providers = [
		...known.filter((id) => registered.includes(id)),
		...registered.filter((id) => !known.includes(id)),
	];
	const comingSoon = data
		? known.filter((id) => !registered.includes(id))
		: [];
	const pendingProvider = data?.pendingProvider;
	const update = useMutation({
		mutationFn: async ({
			path,
			accountId,
		}: {
			path: string;
			accountId?: string;
			notice: string;
		}) => {
			const response = await fetch(path, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ organizationId, accountId }),
			});
			if (!response.ok) {
				const error = await response.json().catch(() => ({}));
				throw new Error(
					typeof error.error === "string"
						? error.error
						: "The request failed. Try again.",
				);
			}
		},
		onMutate: () => setNotice(""),
		onSuccess: async (_, variables) => {
			if (status) {
				const url = new URL(window.location.href);
				url.searchParams.delete("connection");
				url.searchParams.delete("provider");
				window.history.replaceState(null, "", url);
			}
			setNotice(variables.notice);
			setDisconnect(null);
			setSelectedAccount("");
			await client.invalidateQueries({
				queryKey: connectionQuery(viewerId, organizationId).queryKey,
			});
		},
	});

	function connect(provider: string, record?: PublicConnection) {
		const path = `/api/connections/${encodeURIComponent(provider)}/connect`;
		const label = record
			? "Reconnect"
			: `Connect ${providerName(provider)}`;
		if (!data?.providerSetup[provider]?.available) {
			return (
				<Button size="sm" type="button" variant="outline" disabled>
					{label}
				</Button>
			);
		}
		if (provider !== "shopify" || record) {
			return (
				<Button
					asChild
					size="sm"
					variant={record ? "outline" : "primary"}
				>
					<a
						aria-label={
							record
								? `Reconnect ${record.accountName}`
								: `Connect ${providerName(provider)}`
						}
						href={scopedUrl(
							path,
							organizationId,
							provider === "shopify"
								? record?.externalAccountId
								: undefined,
						)}
					>
						{record
							? "Reconnect"
							: data?.connections.some(
										(item) => item.provider === provider,
									)
								? "Connect another account"
								: label}
					</a>
				</Button>
			);
		}
		if (!showShop) {
			return (
				<Button
					type="button"
					size="sm"
					variant="primary"
					aria-label="Connect Shopify"
					onClick={() => setShowShop(true)}
				>
					{data?.connections.some(
						(item) => item.provider === provider,
					)
						? "Connect another store"
						: label}
				</Button>
			);
		}
		return (
			<form className="space-y-2" action={path} method="get">
				{organizationId && (
					<input
						type="hidden"
						name="organizationId"
						value={organizationId}
					/>
				)}
				<label htmlFor="shop-domain" className="text-sm font-medium">
					Shopify store domain
				</label>
				<Input
					name="shop"
					id="shop-domain"
					value={shop}
					onChange={(event) => setShop(event.target.value)}
					autoComplete="off"
					autoCapitalize="none"
					spellCheck={false}
					placeholder="your-store.myshopify.com"
					required
					maxLength={77}
					pattern="[a-zA-Z0-9](?:[a-zA-Z0-9\-]{0,61}[a-zA-Z0-9])?\.myshopify\.com"
					title="Enter a store domain such as your-store.myshopify.com"
				/>
				<div className="flex flex-wrap gap-2">
					<Button size="sm" type="submit" variant="primary">
						Continue to Shopify
					</Button>
					<Button
						size="sm"
						type="button"
						variant="ghost"
						onClick={() => setShowShop(false)}
					>
						Cancel
					</Button>
				</div>
			</form>
		);
	}

	return (
		<section
			aria-labelledby="report-connections-title"
			className="space-y-3"
		>
			<div>
				<h2
					id="report-connections-title"
					className="text-lg font-semibold"
				>
					Connections
				</h2>
				{empty && (
					<p className="mt-1 text-sm text-muted-foreground">
						Connect Shopify to see store sales and refunds. Add an
						ad account to compare campaign spend.
					</p>
				)}
			</div>
			{data?.canEdit && <TrackingLinkForm />}
			{!notice &&
				(status !== "connected" ||
					data?.connections.some(
						(item) =>
							item.provider === params.get("provider") &&
							(item.status === "active" ||
								item.status === "syncing"),
					)) &&
				Object.hasOwn(callbackMessages, status) && (
					<Alert
						variant={status === "connected" ? "success" : "error"}
					>
						{callbackMessages[status]}
					</Alert>
				)}
			{failed && (
				<Alert variant="error">
					Your connections could not be loaded.{" "}
					<button
						type="button"
						className="font-medium underline"
						onClick={retry}
					>
						Retry
					</button>
				</Alert>
			)}
			{pending && (
				<p className="text-sm text-muted-foreground" role="status">
					Loading connections…
				</p>
			)}
			{data && !data.canEdit && (
				<p className="text-sm text-muted-foreground">
					Workspace owners and admins can manage connections.
				</p>
			)}
			{!notice &&
				status === "choose_account" &&
				data?.canEdit &&
				!pendingProvider && (
					<Alert variant="error">
						Your account selection expired. Choose Connect to start
						again.
					</Alert>
				)}
			{data?.canEdit &&
				pendingProvider &&
				data.pendingAccounts.length > 0 && (
					<Card className="space-y-3 p-4">
						<label
							htmlFor="connection-account"
							className="block text-sm font-medium"
						>
							Choose{" "}
							{pendingProvider === "meta"
								? "a Meta ad account"
								: `an account for ${providerName(pendingProvider)}`}
						</label>
						<select
							id="connection-account"
							className="h-9 w-full max-w-sm rounded-md border bg-card px-3 text-sm"
							value={selectedAccount}
							onChange={(event) =>
								setSelectedAccount(event.target.value)
							}
						>
							<option value="">Select an account</option>
							{data.pendingAccounts.map((account) => (
								<option key={account.id} value={account.id}>
									{account.name} ({account.id})
								</option>
							))}
						</select>
						<Button
							type="button"
							size="sm"
							variant="primary"
							className="block"
							disabled={!selectedAccount || update.isPending}
							onClick={() =>
								update.mutate({
									path: `/api/connections/${encodeURIComponent(pendingProvider)}/select`,
									accountId: selectedAccount,
									notice: "Account connected. The first sync will run automatically.",
								})
							}
						>
							Connect account
						</Button>
					</Card>
				)}
			{update.isError && (
				<Alert variant="error">{update.error.message}</Alert>
			)}
			<p role="status" className="text-sm empty:hidden">
				{notice}
			</p>
			<div className="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-3">
				{providers.map((provider) => {
					const records =
						data?.connections.filter(
							(record) => record.provider === provider,
						) ?? [];
					return (
						<Card
							key={provider}
							role="group"
							aria-label={providerName(provider)}
							className="min-w-0 space-y-3 p-4"
						>
							<h3 className="font-semibold">
								{providerName(provider)}
							</h3>
							{data?.providerSetup[provider] && (
								<p className="text-xs text-muted-foreground">
									{data.providerSetup[provider].message}
									{data.canEdit &&
										data.providerSetup[provider].missing
											.length > 0 && (
											<span className="mt-1 block break-words">
												Server settings needed:{" "}
												{data.providerSetup[
													provider
												].missing.join(", ")}
												.
											</span>
										)}
								</p>
							)}
							{provider === "shopify" && data && (
								<p className="text-xs text-muted-foreground">
									Imports the last {data.shopifyHistoryDays}{" "}
									days of orders.
								</p>
							)}
							{records.map((record) => (
								<div
									key={record.id}
									className="space-y-2 border-t pt-3 text-sm"
								>
									<p className="break-words font-medium">
										{record.accountName}
									</p>
									<p
										className={
											record.status === "active"
												? "font-medium text-teal-700 dark:text-teal-300"
												: "font-medium"
										}
									>
										{connectionStatusLabel(record.status)}
									</p>
									<p className="text-xs text-muted-foreground">
										{record.lastSyncedAt ? (
											<>
												Last synced{" "}
												<time
													dateTime={
														record.lastSyncedAt
													}
												>
													{new Intl.DateTimeFormat(
														locale,
														{
															dateStyle: "medium",
															timeStyle: "short",
														},
													).format(
														new Date(
															record.lastSyncedAt,
														),
													)}
												</time>
											</>
										) : (
											"Last synced: Never"
										)}
									</p>
									{record.lastError && (
										<p className="break-words text-xs text-muted-foreground">
											{record.lastError}
										</p>
									)}
									{data?.canEdit && (
										<div className="flex flex-wrap gap-2">
											{record.status ===
											"needs_reconnect" ? (
												connect(provider, record)
											) : (
												<Button
													type="button"
													size="sm"
													variant="outline"
													disabled={
														update.isPending ||
														record.status ===
															"syncing"
													}
													onClick={() =>
														update.mutate({
															path: `/api/connections/${encodeURIComponent(record.id)}/sync`,
															notice: "Sync requested.",
														})
													}
												>
													Sync now
												</Button>
											)}
											{disconnect !== record.id && (
												<Button
													type="button"
													size="sm"
													variant="ghost"
													onClick={() =>
														setDisconnect(record.id)
													}
												>
													Disconnect
												</Button>
											)}
										</div>
									)}
									{data?.canEdit &&
										disconnect === record.id && (
											<div className="space-y-2">
												<p>
													Disconnect{" "}
													{record.accountName} from
													this workspace?
												</p>
												<div className="flex flex-wrap gap-2">
													<Button
														type="button"
														size="sm"
														variant="error"
														disabled={
															update.isPending
														}
														onClick={() =>
															update.mutate({
																path: `/api/connections/${encodeURIComponent(record.id)}/disconnect`,
																notice: "Account disconnected.",
															})
														}
													>
														Confirm disconnect
													</Button>
													<Button
														type="button"
														size="sm"
														variant="outline"
														onClick={() =>
															setDisconnect(null)
														}
													>
														Cancel
													</Button>
												</div>
											</div>
										)}
								</div>
							))}
							{data?.canEdit && connect(provider)}
						</Card>
					);
				})}
				{comingSoon.map((id) => (
					<Card key={id} className="min-w-0 space-y-3 p-4">
						<h3 className="font-semibold text-muted-foreground">
							{providerName(id)}
						</h3>
						<Button
							type="button"
							size="sm"
							variant="outline"
							disabled
						>
							Coming soon
						</Button>
					</Card>
				))}
			</div>
		</section>
	);
}
