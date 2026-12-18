import type { CSSProperties } from "react";

const HONEYPOT_STYLE: CSSProperties = {
	position: "absolute",
	left: "-9999px",
	width: "1px",
	height: "1px",
	opacity: 0,
	pointerEvents: "none",
};

/**
 * Props for the visually hidden anti-bot honeypot input.
 */
export type HoneypotFieldProps = {
	readonly value: string;
	readonly onChange: (value: string) => void;
};

/**
 * Visually hidden honeypot field used by public forms to filter automated spam bots.
 */
export function HoneypotField({ value, onChange }: HoneypotFieldProps) {
	return (
		<input
			type="text"
			name="website"
			tabIndex={-1}
			autoComplete="off"
			aria-hidden="true"
			value={value}
			onChange={(e) => onChange(e.target.value)}
			style={HONEYPOT_STYLE}
		/>
	);
}
