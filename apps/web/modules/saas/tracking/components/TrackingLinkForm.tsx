"use client";

import {
	createTrackingLink,
	socialSources,
} from "@repo/api/modules/connections/social-campaign";
import { Button } from "@ui/components/button";
import { Input } from "@ui/components/input";
import { Label } from "@ui/components/label";
import { CopyIcon, LinkIcon } from "lucide-react";
import { useRef, useState } from "react";
import { useIsClient } from "usehooks-ts";

export function TrackingLinkForm() {
	const isClient = useIsClient();
	const [source, setSource] = useState("linkedin");
	const [link, setLink] = useState("");
	const [message, setMessage] = useState("");
	const output = useRef<HTMLInputElement>(null);

	async function copyLink() {
		try {
			await navigator.clipboard.writeText(link);
			setMessage("Link copied.");
		} catch {
			output.current?.focus();
			output.current?.select();
			try {
				if (document.execCommand("copy")) {
					setMessage("Link copied.");
					return;
				}
			} catch {
				/* Device clipboard controls can require a native copy action. */
			}
			setMessage("The link is selected. Use your device’s Copy command.");
		}
	}

	return (
		<details className="rounded-2xl border bg-card px-4 py-3.5 sm:px-5">
			<summary className="w-fit cursor-pointer rounded-sm font-semibold focus-visible:outline-2 focus-visible:outline-ring">
				<LinkIcon
					aria-hidden="true"
					className="mx-1.5 inline size-4 text-primary"
				/>{" "}
				Create tracking link
			</summary>
			<p className="my-3 text-sm text-muted-foreground">
				Share a tagged URL in an unpaid post. Your connected store can
				credit a sale when it captures the campaign on an order.
			</p>
			<form
				onChange={() => {
					setLink("");
					setMessage("");
				}}
				onSubmit={(event) => {
					event.preventDefault();
					const fields = new FormData(event.currentTarget);
					try {
						const tag =
							source === "other"
								? String(fields.get("customSource") || "other")
								: source;
						setLink(
							createTrackingLink(
								String(fields.get("destination")),
								tag,
								String(fields.get("campaign")),
							),
						);
						setMessage("");
					} catch (error) {
						setLink("");
						setMessage(
							error instanceof Error
								? error.message
								: "Check the URL and campaign name.",
						);
					}
				}}
			>
				<fieldset
					disabled={!isClient}
					className="grid min-w-0 gap-3 sm:grid-cols-2"
				>
					<div className="space-y-1 sm:col-span-2">
						<Label htmlFor="tracking-destination">
							Product or landing-page URL
						</Label>
						<Input
							id="tracking-destination"
							name="destination"
							type="url"
							required
							placeholder="https://shop.example/products/launch"
						/>
					</div>
					<div className="space-y-1">
						<Label htmlFor="tracking-source">Post source</Label>
						<select
							id="tracking-source"
							value={source}
							onChange={(event) => setSource(event.target.value)}
							className="h-9 w-full rounded-md border bg-card px-3 text-sm"
						>
							{Object.entries(socialSources).map(
								([id, label]) => (
									<option key={id} value={id}>
										{label}
									</option>
								),
							)}
						</select>
					</div>
					<div className="space-y-1">
						<Label htmlFor="tracking-campaign">Campaign name</Label>
						<Input
							id="tracking-campaign"
							name="campaign"
							maxLength={200}
							required
							placeholder="December launch"
						/>
					</div>
					{source === "other" && (
						<div className="space-y-1 sm:col-span-2">
							<Label htmlFor="tracking-custom-source">
								Custom source (optional)
							</Label>
							<Input
								id="tracking-custom-source"
								name="customSource"
								maxLength={80}
								placeholder="Other"
							/>
						</div>
					)}
					<Button
						className="justify-self-start"
						size="sm"
						variant="primary"
						type="submit"
					>
						Generate link
					</Button>
				</fieldset>
			</form>
			{link && (
				<div className="mt-4 space-y-1 border-t pt-3">
					<Label htmlFor="tracking-result">Tracking link</Label>
					<div className="flex flex-wrap items-center gap-2">
						<input
							ref={output}
							id="tracking-result"
							className="h-9 min-w-40 flex-1 rounded-md border bg-card px-3 text-sm"
							value={link}
							readOnly
							onFocus={(event) => event.target.select()}
						/>
						<Button
							size="sm"
							variant="outline"
							type="button"
							onClick={copyLink}
						>
							<CopyIcon aria-hidden="true" className="size-4" />{" "}
							Copy link
						</Button>
					</div>
				</div>
			)}
			<p role="status" className="mt-2 text-sm empty:hidden">
				{message}
			</p>
		</details>
	);
}
