import { afterEach, describe, expect, it } from "bun:test";
import {
	generateOAuthState,
	isOAuthProvider,
	oauthProviders,
	readCookieValue,
	resolveOAuthConfig,
	resolveSiteOrigin,
	timingSafeEqualStrings,
} from "./auth";

describe("OAuth provider registry & helpers", () => {
	const originalEnv = { ...process.env };

	afterEach(() => {
		process.env = { ...originalEnv };
	});

	it("validates registered OAuth providers", () => {
		expect(isOAuthProvider("github")).toBe(true);
		expect(isOAuthProvider("gitlab")).toBe(true);
		expect(isOAuthProvider("google")).toBe(false);
		expect(isOAuthProvider(null)).toBe(false);
		expect(isOAuthProvider("toString")).toBe(false);
	});

	it("every registered provider satisfies the OAuthProviderSpec contract", () => {
		for (const [key, spec] of Object.entries(oauthProviders)) {
			expect<string>(spec.id).toBe(key);
			expect(spec.tokenHost.startsWith("https://")).toBe(true);
			expect(spec.tokenPath.startsWith("/")).toBe(true);
			expect(spec.authorizePath.startsWith("/")).toBe(true);
			expect(spec.scope.length).toBeGreaterThan(0);
		}
	});

	it("generates unique 48-char cryptographic hex state tokens", () => {
		const a = generateOAuthState();
		const b = generateOAuthState();
		expect(a).toMatch(/^[0-9a-f]{48}$/);
		expect(b).toMatch(/^[0-9a-f]{48}$/);
		expect(a).not.toBe(b);
	});

	it("compares strings in constant time", () => {
		expect(timingSafeEqualStrings("abc123", "abc123")).toBe(true);
		expect(timingSafeEqualStrings("abc123", "abc124")).toBe(false);
		expect(timingSafeEqualStrings("short", "longer")).toBe(false);
	});

	it("extracts named cookie values", () => {
		const header = "locale=vi; nitrobase_oauth_state=deadbeef; other=1";
		expect(readCookieValue(header, "nitrobase_oauth_state")).toBe("deadbeef");
		expect(readCookieValue(header, "missing")).toBeNull();
		expect(readCookieValue(null, "nitrobase_oauth_state")).toBeNull();
	});

	it("fails fast when OAuth credentials are missing", () => {
		delete process.env.OAUTH_GITHUB_CLIENT_ID;
		delete process.env.OAUTH_GITHUB_CLIENT_SECRET;
		expect(() => resolveOAuthConfig("github")).toThrow();

		process.env.OAUTH_GITHUB_CLIENT_ID = "cid";
		process.env.OAUTH_GITHUB_CLIENT_SECRET = "csecret";
		const cfg = resolveOAuthConfig("github");
		expect(cfg.client.id).toBe("cid");
		expect(cfg.client.secret).toBe("csecret");
	});

	it("validates SITE_URL origin and rejects non-HTTP schemes", () => {
		process.env.SITE_URL = "https://nitrobase.app/some/path";
		expect(resolveSiteOrigin()).toBe("https://nitrobase.app");

		process.env.SITE_URL = "javascript:alert(1)";
		expect(() => resolveSiteOrigin()).toThrow();
	});
});
