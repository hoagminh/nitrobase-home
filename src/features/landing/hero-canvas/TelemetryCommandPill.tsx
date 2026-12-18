import { useLingui } from "@lingui/react";
import type { TelemetryLogEntry } from "./types";

/**
 * Props for the interactive deployment telemetry command pill.
 */
export type TelemetryCommandPillProps = {
	readonly log: TelemetryLogEntry;
	readonly simulating: boolean;
	readonly styles: Record<string, string>;
	readonly onSimulate: () => void;
};

/**
 * Interactive command pill at the bottom of the Hero canvas that triggers deploy simulation.
 */
export function TelemetryCommandPill({
	log,
	simulating,
	styles,
	onSimulate,
}: TelemetryCommandPillProps) {
	const { i18n } = useLingui();

	return (
		<button
			type="button"
			className={styles.telemetryPill}
			onClick={onSimulate}
			title={i18n._("Click to simulate full deployment workflow")}
		>
			<span className={styles.pillDot} />
			<span className={styles.pillTag}>{log.tag}</span>
			<span className={styles.pillText}>{log.text}</span>
			<span className={styles.pillAction}>
				{simulating ? i18n._("Simulating...") : i18n._("Simulate")}
			</span>
		</button>
	);
}
