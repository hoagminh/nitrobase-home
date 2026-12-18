import type { CanvasPoint, Ripple } from "./types";

/** Maximum simultaneous click ripples to bound per-frame canvas work. */
export const MAX_CANVAS_RIPPLES = 12;

/**
 * Interpolates a point along a polyline for `progress` in `[0, 1]`.
 * Guards against zero-length segments (`0 / 0` NaN).
 */
export function getPolylinePosition(
	waypoints: readonly CanvasPoint[],
	progress: number,
): CanvasPoint {
	if (waypoints.length === 0) return { x: 0, y: 0 };
	if (waypoints.length === 1) return waypoints[0];

	let totalDist = 0;
	for (let i = 0; i < waypoints.length - 1; i++) {
		totalDist += Math.hypot(
			waypoints[i + 1].x - waypoints[i].x,
			waypoints[i + 1].y - waypoints[i].y,
		);
	}
	if (totalDist === 0) return waypoints[0];

	let targetDist = Math.max(0, Math.min(1, progress)) * totalDist;
	for (let i = 0; i < waypoints.length - 1; i++) {
		const segDist = Math.hypot(
			waypoints[i + 1].x - waypoints[i].x,
			waypoints[i + 1].y - waypoints[i].y,
		);
		if (segDist === 0) continue;
		if (targetDist <= segDist) {
			const ratio = targetDist / segDist;
			return {
				x: waypoints[i].x + (waypoints[i + 1].x - waypoints[i].x) * ratio,
				y: waypoints[i].y + (waypoints[i + 1].y - waypoints[i].y) * ratio,
			};
		}
		targetDist -= segDist;
	}
	return waypoints[waypoints.length - 1];
}

/**
 * Appends a ripple to the active list while enforcing `MAX_CANVAS_RIPPLES`.
 */
export function pushBoundedRipple(
	ripples: Ripple[],
	x: number,
	y: number,
): void {
	if (ripples.length >= MAX_CANVAS_RIPPLES) {
		ripples.shift();
	}
	ripples.push({
		x,
		y,
		radius: 0,
		maxRadius: 220,
		alpha: 1,
	});
}
