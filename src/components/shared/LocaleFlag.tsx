import type { CSSProperties, ReactNode } from "react";
import type { Locale } from "#/libs/i18n";

export type LocaleFlagShape = "rect" | "circle";

export interface LocaleFlagProps {
	locale: Locale;
	shape?: LocaleFlagShape;
	size?: number;
	className?: string;
}

const FLAG_SVG_CONTENT = {
	en: (
		<>
			<rect width="24" height="18" fill="#FFFFFF" />
			<rect y="0" width="24" height="1.385" fill="#B22234" />
			<rect y="2.77" width="24" height="1.385" fill="#B22234" />
			<rect y="5.54" width="24" height="1.385" fill="#B22234" />
			<rect y="8.31" width="24" height="1.385" fill="#B22234" />
			<rect y="11.08" width="24" height="1.385" fill="#B22234" />
			<rect y="13.85" width="24" height="1.385" fill="#B22234" />
			<rect y="16.615" width="24" height="1.385" fill="#B22234" />
			<rect width="11.5" height="9.7" fill="#3C3B6E" />
			<g fill="#FFFFFF">
				<circle cx="4.2" cy="2.3" r="0.65" />
				<circle cx="6.8" cy="2.3" r="0.65" />
				<circle cx="9.4" cy="2.3" r="0.65" />
				<circle cx="5.5" cy="4.2" r="0.65" />
				<circle cx="8.1" cy="4.2" r="0.65" />
				<circle cx="4.2" cy="6.1" r="0.65" />
				<circle cx="6.8" cy="6.1" r="0.65" />
				<circle cx="9.4" cy="6.1" r="0.65" />
				<circle cx="5.5" cy="8.0" r="0.65" />
				<circle cx="8.1" cy="8.0" r="0.65" />
			</g>
		</>
	),
	vi: (
		<>
			<rect width="24" height="18" fill="#DA251D" />
			<polygon
				points="12,4.2 13.4,8.5 17.9,8.5 14.25,11.15 15.65,15.45 12,12.8 8.35,15.45 9.75,11.15 6.1,8.5 10.6,8.5"
				fill="#FFCD00"
			/>
		</>
	),
	de: (
		<>
			<rect y="0" width="24" height="6" fill="#111111" />
			<rect y="6" width="24" height="6" fill="#DD0000" />
			<rect y="12" width="24" height="6" fill="#FFCE00" />
		</>
	),
	fr: (
		<>
			<rect x="0" width="8" height="18" fill="#002395" />
			<rect x="8" width="8" height="18" fill="#FFFFFF" />
			<rect x="16" width="8" height="18" fill="#ED2939" />
		</>
	),
	zh: (
		<>
			<rect width="24" height="18" fill="#DE2910" />
			<polygon
				points="6.6,3.4 7.35,5.7 9.75,5.7 7.8,7.1 8.55,9.4 6.6,7.98 4.65,9.4 5.4,7.1 3.45,5.7 5.85,5.7"
				fill="#FFDE00"
			/>
			<g fill="#FFDE00">
				<circle cx="10.8" cy="3.5" r="0.8" />
				<circle cx="12.2" cy="5.3" r="0.8" />
				<circle cx="12.2" cy="7.6" r="0.8" />
				<circle cx="10.8" cy="9.4" r="0.8" />
			</g>
		</>
	),
} satisfies Record<Locale, ReactNode>;

/**
 * Renders a crisp inline SVG country flag for the given locale in either
 * rounded-rectangle (dropdown item) or circular (trigger button) form.
 */
export function LocaleFlag({
	locale,
	shape = "rect",
	size,
	className,
}: LocaleFlagProps) {
	const isCircle = shape === "circle";
	const width = isCircle ? (size ?? 18) : (size ?? 20);
	const height = isCircle ? width : Math.round((width * 3) / 4);

	const wrapperStyle: CSSProperties = {
		display: "inline-flex",
		alignItems: "center",
		justifyContent: "center",
		width,
		height,
		borderRadius: isCircle ? "9999px" : "3px",
		overflow: "hidden",
		flexShrink: 0,
		boxShadow: "0 0 0 1px rgba(128, 128, 128, 0.25)",
	};

	return (
		<span style={wrapperStyle} className={className} aria-hidden="true">
			<svg
				viewBox="0 0 24 18"
				width={width}
				height={height}
				preserveAspectRatio="xMidYMid slice"
				aria-hidden="true"
				focusable="false"
				style={{ display: "block", width: "100%", height: "100%" }}
			>
				{FLAG_SVG_CONTENT[locale]}
			</svg>
		</span>
	);
}
