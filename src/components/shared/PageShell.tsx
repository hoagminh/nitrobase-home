import type { ReactNode } from "react";
import { Footer } from "#/components/landing/Footer/Footer";
import { Navbar } from "#/components/landing/Navbar/Navbar";

/**
 * Props for the standard full-height page layout shell.
 */
export type PageShellProps = {
	readonly children: ReactNode;
};

/**
 * Shared full-height page layout containing the global Navbar, main region, and Footer.
 */
export function PageShell({ children }: PageShellProps) {
	return (
		<div
			style={{
				minHeight: "100vh",
				display: "flex",
				flexDirection: "column",
				overflowX: "clip",
			}}
		>
			<Navbar />
			<main style={{ flex: 1, minWidth: 0, width: "100%" }}>{children}</main>
			<Footer />
		</div>
	);
}
