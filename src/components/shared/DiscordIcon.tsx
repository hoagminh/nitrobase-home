/**
 * Props for the Discord brand mark SVG icon.
 */
export type DiscordIconProps = {
	readonly size?: number;
};

/**
 * Stroked Discord SVG icon matching Lucide icon weights across Navbar, Docs, Blog, and Footer.
 */
export function DiscordIcon({ size = 18 }: DiscordIconProps) {
	return (
		<svg
			width={size}
			height={size}
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="2"
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden="true"
		>
			<path d="M18 6h0a14.5 14.5 0 0 0-4-1.5 9.6 9.6 0 0 0-.4 1.5 13.8 13.8 0 0 0-3.2 0 9.6 9.6 0 0 0-.4-1.5 14.5 14.5 0 0 0-4 1.5C3.5 11 3.5 16 5 18a14.5 14.5 0 0 0 4.5 2.5 11 11 0 0 0 1-1.5 9 9 0 0 1-2.5-1.2c.2-.2.4-.3.6-.5a10 10 0 0 0 8 0c.2.2.4.3.6.5a9 9 0 0 1-2.5 1.2 11 11 0 0 0 1 1.5 14.5 14.5 0 0 0 4.5-2.5c1.5-2 1.5-7-1-12z" />
			<circle cx="8.5" cy="12" r="1.5" />
			<circle cx="15.5" cy="12" r="1.5" />
		</svg>
	);
}
