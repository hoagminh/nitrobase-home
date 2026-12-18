declare module "bun:test" {
	export function describe(name: string, fn: () => void): void;
	export function it(name: string, fn: () => void | Promise<void>): void;
	export function afterEach(fn: () => void | Promise<void>): void;

	export interface Matchers<T> {
		toBe(expected: T): void;
		toEqual(expected: unknown): void;
		toContain(expected: unknown): void;
		toMatch(expected: RegExp | string): void;
		toHaveLength(expected: number): void;
		toBeNull(): void;
		toBeGreaterThan(expected: number): void;
		toBeCloseTo(expected: number, precision?: number): void;
		toThrow(expected?: string | RegExp): void;
		readonly not: Matchers<T>;
	}

	export function expect<T>(actual: T): Matchers<T>;
}
