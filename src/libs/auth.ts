/**
 * Supported OAuth providers for Sveltia CMS authentication.
 */
export type OAuthProviderId = "github" | "gitlab";

/**
 * Static configuration contract for an OAuth provider.
 */
export type OAuthProviderSpec = {
	readonly id: OAuthProviderId;
	readonly scope: string;
	readonly tokenHost: string;
	readonly tokenPath: string;
	readonly authorizePath: string;
	readonly clientIdEnv: string;
	readonly clientSecretEnv: string;
};

/**
 * Resolved OAuth provider configuration including runtime credentials.
 */
export type ResolvedOAuthConfig = {
	readonly provider: OAuthProviderId;
	readonly scope: string;
	readonly client: {
		readonly id: string;
		readonly secret: string;
	};
	readonly auth: {
		readonly tokenHost: string;
		readonly tokenPath: string;
		readonly authorizePath: string;
	};
};

/**
 * Registry of supported OAuth providers. Adding a provider = one entry here.
 */
export const oauthProviders = {
	github: {
		id: "github",
		scope: "repo,user",
		tokenHost: "https://github.com",
		tokenPath: "/login/oauth/access_token",
		authorizePath: "/login/oauth/authorize",
		clientIdEnv: "OAUTH_GITHUB_CLIENT_ID",
		clientSecretEnv: "OAUTH_GITHUB_CLIENT_SECRET",
	},
	gitlab: {
		id: "gitlab",
		scope: "api",
		tokenHost: "https://gitlab.com",
		tokenPath: "/oauth/token",
		authorizePath: "/oauth/authorize",
		clientIdEnv: "OAUTH_GITLAB_CLIENT_ID",
		clientSecretEnv: "OAUTH_GITLAB_CLIENT_SECRET",
	},
} as const satisfies Record<OAuthProviderId, OAuthProviderSpec>;

/** Cookie name used to store the CSRF state token during OAuth login. */
export const OAUTH_STATE_COOKIE = "nitrobase_oauth_state";

/**
 * Type guard verifying whether a string is a registered OAuth provider ID.
 */
export function isOAuthProvider(
	value: string | null,
): value is OAuthProviderId {
	return value !== null && Object.hasOwn(oauthProviders, value);
}

/**
 * Resolves runtime OAuth credentials and endpoints for a provider.
 * Throws if required environment variables are missing.
 */
export function resolveOAuthConfig(
	provider: OAuthProviderId,
): ResolvedOAuthConfig {
	const spec = oauthProviders[provider];
	const id = process.env[spec.clientIdEnv]?.trim();
	const secret = process.env[spec.clientSecretEnv]?.trim();

	if (!id || !secret) {
		throw new Error(
			`Missing OAuth credentials for provider "${provider}" (${spec.clientIdEnv} / ${spec.clientSecretEnv}).`,
		);
	}

	return {
		provider,
		scope: spec.scope,
		client: { id, secret },
		auth: {
			tokenHost: spec.tokenHost,
			tokenPath: spec.tokenPath,
			authorizePath: spec.authorizePath,
		},
	};
}

/**
 * Resolves and validates the canonical SITE_URL origin for OAuth redirects and postMessage.
 */
export function resolveSiteOrigin(fallbackOrigin?: string): string {
	const raw = process.env.SITE_URL?.trim() || fallbackOrigin?.trim();
	if (!raw) {
		throw new Error("Missing SITE_URL environment variable.");
	}
	const parsed = new URL(raw);
	if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
		throw new Error("SITE_URL must use http or https protocol.");
	}
	return parsed.origin;
}

/**
 * Generates a cryptographically strong random hex token for OAuth CSRF state.
 */
export function generateOAuthState(): string {
	const bytes = new Uint8Array(24);
	crypto.getRandomValues(bytes);
	return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Constant-time string comparison for CSRF state / signature tokens.
 */
export function timingSafeEqualStrings(a: string, b: string): boolean {
	if (a.length !== b.length) return false;
	let diff = 0;
	for (let i = 0; i < a.length; i++) {
		diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
	}
	return diff === 0;
}

/**
 * Extracts a named cookie value from an HTTP Cookie header.
 */
export function readCookieValue(
	cookieHeader: string | null,
	name: string,
): string | null {
	if (!cookieHeader) return null;
	const prefix = `${name}=`;
	for (const part of cookieHeader.split(";")) {
		const trimmed = part.trim();
		if (trimmed.startsWith(prefix)) {
			return trimmed.slice(prefix.length);
		}
	}
	return null;
}
