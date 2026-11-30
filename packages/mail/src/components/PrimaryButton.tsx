import React, { type PropsWithChildren } from "react";
import { Button } from "react-email";

export default function PrimaryButton({
	href,
	children,
}: PropsWithChildren<{
	href: string;
}>) {
	return (
		<Button
			href={href}
			className="rounded-full bg-primary px-4 py-2 text-lg text-primary-foreground"
		>
			{children}
		</Button>
	);
}
