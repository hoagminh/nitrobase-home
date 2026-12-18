import { useLingui } from "@lingui/react";
import type { StationId, WorkflowStation } from "./types";

/**
 * Props for the floating Node Inspector card.
 */
export type NodeInspectorCardProps = {
	readonly station: WorkflowStation;
	readonly styles: Record<string, string>;
	readonly onClose: () => void;
};

/**
 * Floating blueprint inspector popup showing station specs when a canvas node is selected.
 */
export function NodeInspectorCard({
	station,
	styles,
	onClose,
}: NodeInspectorCardProps) {
	const { i18n } = useLingui();
	const positionClassMap: Record<StationId, string> = {
		vps: styles.inspectorVps,
		forge: styles.inspectorForge,
		stack: styles.inspectorStack,
		backup: styles.inspectorBackup,
	};

	return (
		<div className={`${styles.nodeInspector} ${positionClassMap[station.id]}`}>
			<div className={styles.inspectorHeader}>
				<div className={styles.inspectorTitle}>
					<span>{station.name}</span>
				</div>
				<div className={styles.inspectorControls}>
					<span
						className={styles.inspectorStatus}
						style={{
							color: station.statusColor,
							backgroundColor: `${station.statusColor}18`,
						}}
					>
						{station.status}
					</span>
					<button
						type="button"
						className={styles.inspectorCloseBtn}
						onClick={(e) => {
							e.stopPropagation();
							onClose();
						}}
						aria-label={i18n._("Close inspector")}
					>
						×
					</button>
				</div>
			</div>
			<div className={styles.inspectorDesc}>{station.description}</div>
			<div className={styles.inspectorSpecList}>
				{station.specs.map((spec) => (
					<div key={spec} className={styles.inspectorSpecItem}>
						{spec}
					</div>
				))}
			</div>
		</div>
	);
}
