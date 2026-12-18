import { describe, expect, it } from "bun:test";
import {
	getPolylinePosition,
	MAX_CANVAS_RIPPLES,
	pushBoundedRipple,
} from "./geometry";
import type { Ripple } from "./types";

describe("HeroWorkflowCanvas geometry helpers", () => {
	it("interpolates midpoint along a polyline", () => {
		const pts = [
			{ x: 0, y: 0 },
			{ x: 100, y: 0 },
			{ x: 100, y: 100 },
		];
		const mid = getPolylinePosition(pts, 0.5);
		expect(mid.x).toBeCloseTo(100, 5);
		expect(mid.y).toBeCloseTo(0, 5);
	});

	it("guards against zero-length segments and empty inputs without NaN", () => {
		expect(getPolylinePosition([], 0.5)).toEqual({ x: 0, y: 0 });
		const dup = [
			{ x: 10, y: 20 },
			{ x: 10, y: 20 },
		];
		const pos = getPolylinePosition(dup, 0.5);
		expect(Number.isNaN(pos.x)).toBe(false);
		expect(Number.isNaN(pos.y)).toBe(false);
		expect(pos).toEqual({ x: 10, y: 20 });
	});

	it("caps active ripples to MAX_CANVAS_RIPPLES", () => {
		const ripples: Ripple[] = [];
		for (let i = 0; i < MAX_CANVAS_RIPPLES + 10; i++) {
			pushBoundedRipple(ripples, i, i);
		}
		expect(ripples).toHaveLength(MAX_CANVAS_RIPPLES);
		expect(ripples[ripples.length - 1].x).toBe(MAX_CANVAS_RIPPLES + 9);
	});
});
