import { createFileRoute } from "@tanstack/react-router";
import {
	generateOAuthState,
	isOAuthProvider,
	OAUTH_STATE_COOKIE,
	resolveOAuthConfig,
	resolveSiteOrigin,
} from "#/libs/auth";

export const Route = createFileRoute("/api/auth/")({
	server: {
		handlers: {
			GET: async ({ request }) => {
				const requestUrl = new URL(request.url);
				const provider = requestUrl.searchParams.get("provider");

				if (!isOAuthProvider(provider)) {
					return new Response("Provider not found!", { status: 404 });
				}

				try {
					const authConfig = resolveOAuthConfig(provider);
					const siteOrigin = resolveSiteOrigin(requestUrl.origin);
					const state = generateOAuthState();

					const params = new URLSearchParams({
						client_id: authConfig.client.id,
						redirect_uri: `${siteOrigin}/api/auth/callback?provider=${provider}`,
						scope: authConfig.scope,
						state,
					});

					const authorizationUri = new URL(
						`${authConfig.auth.tokenHost}${authConfig.auth.authorizePath}?${params.toString()}`,
					);

					const isSecure = siteOrigin.startsWith("https:");
					const cookieParts = [
						`${OAUTH_STATE_COOKIE}=${state}`,
						"HttpOnly",
						"SameSite=Lax",
						"Path=/api/auth",
						"Max-Age=600",
						...(isSecure ? ["Secure"] : []),
					];

					return new Response(null, {
						status: 302,
						headers: {
							Location: authorizationUri.toString(),
							"Set-Cookie": cookieParts.join("; "),
							"Cache-Control": "no-store",
						},
					});
				} catch {
					return new Response("OAuth provider is not configured.", {
						status: 500,
					});
				}
			},
		},
	},
});
