import { describe, expect, it } from "bun:test";
import { isHomePath } from "./navigation";

describe("Navigation helpers", () => {
	it("identifies root and localized home paths", () => {
		expect(isHomePath("/")).toBe(true);
		expect(isHomePath("/vi")).toBe(true);
		expect(isHomePath("/de/")).toBe(true);
		expect(isHomePath("/blog")).toBe(false);
		expect(isHomePath("/vi/docs")).toBe(false);
	});
});
