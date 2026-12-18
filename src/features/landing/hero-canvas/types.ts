/**
 * Supported interactive station IDs in the Hero workflow canvas.
 */
export type StationId = "vps" | "forge" | "stack" | "backup";

/**
 * 2D point coordinate in canvas space.
 */
export type CanvasPoint = {
	readonly x: number;
	readonly y: number;
};

/**
 * Expanding click ripple ring rendered on the canvas.
 */
export type Ripple = {
	x: number;
	y: number;
	radius: number;
	maxRadius: number;
	alpha: number;
};

/**
 * Animated packet travelling along a circuit conduit polyline.
 */
export type CircuitPacket = {
	conduitIndex: number;
	waypoints: CanvasPoint[];
	progress: number;
	speed: number;
	color: string;
	size: number;
};

/**
 * Station metadata displayed on the canvas and in the floating Node Inspector.
 */
export type WorkflowStation = {
	readonly id: StationId;
	readonly stageNumber: string;
	readonly name: string;
	readonly badgeTitle: string;
	readonly subtitle: string;
	readonly status: string;
	readonly statusColor: string;
	readonly accentColor: string;
	readonly description: string;
	readonly specs: readonly string[];
};

/**
 * Rotating telemetry log entry displayed in the bottom command pill.
 */
export type TelemetryLogEntry = {
	readonly tag: string;
	readonly stage: number;
	readonly text: string;
};
