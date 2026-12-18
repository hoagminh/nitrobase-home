import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import {
	isOAuthProvider,
	OAUTH_STATE_COOKIE,
	type OAuthProviderId,
	readCookieValue,
	resolveOAuthConfig,
	resolveSiteOrigin,
	timingSafeEqualStrings,
} from "#/libs/auth";

const OAUTH_FETCH_TIMEOUT_MS = 10_000;

const tokenResponseSchema = z.object({
	access_token: z.string().min(1),
});

function serializeForScript(value: unknown): string {
	return JSON.stringify(value)
		.replaceAll("<", "\\u003c")
		.replaceAll(">", "\\u003e")
		.replaceAll("&", "\\u0026");
}

function renderOAuthPopupHtml(
	status: "success" | "error",
	content: { token: string; provider: OAuthProviderId },
	allowedOrigin: string,
): string {
	const safeProvider = serializeForScript(content.provider);
	const safeOrigin = serializeForScript(allowedOrigin);
	const safeMessage = serializeForScript(
		`authorization:${content.provider}:${status}:${JSON.stringify(content)}`,
	);

	return `<!doctype html>
<html>
  <body>
    <script>
      (function () {
        var allowedOrigin = ${safeOrigin};
        var provider = ${safeProvider};
        var payload = ${safeMessage};
        function receiveMessage(message) {
          if (message.origin !== allowedOrigin) return;
          if (window.opener) {
            window.opener.postMessage(payload, allowedOrigin);
          }
          window.removeEventListener("message", receiveMessage, false);
        }
        window.addEventListener("message", receiveMessage, false);
        if (window.opener) {
          window.opener.postMessage("authorizing:" + provider, allowedOrigin);
        }
      })();
    </script>
  </body>
</html>`;
}

function clearStateCookieHeader(isSecure: boolean): string {
	return [
		`${OAUTH_STATE_COOKIE}=`,
		"HttpOnly",
		"SameSite=Lax",
		"Path=/api/auth",
		"Max-Age=0",
		...(isSecure ? ["Secure"] : []),
	].join("; ");
}

export const Route = createFileRoute("/api/auth/callback")({
	server: {
		handlers: {
			GET: async ({ request }) => {
				const requestUrl = new URL(request.url);
				const provider = requestUrl.searchParams.get("provider");
				const code = requestUrl.searchParams.get("code");
				const stateParam = requestUrl.searchParams.get("state");

				if (!isOAuthProvider(provider)) {
					return new Response("Provider not found!", { status: 404 });
				}

				if (!code || !stateParam) {
					return new Response("Missing OAuth code or state.", { status: 400 });
				}

				const storedState = readCookieValue(
					request.headers.get("cookie"),
					OAUTH_STATE_COOKIE,
				);
				if (!storedState || !timingSafeEqualStrings(storedState, stateParam)) {
					return new Response("Invalid OAuth state.", { status: 403 });
				}

				try {
					const authConfig = resolveOAuthConfig(provider);
					const allowedOrigin = resolveSiteOrigin(requestUrl.origin);
					const tokenUri = new URL(
						`${authConfig.auth.tokenHost}${authConfig.auth.tokenPath}`,
					);

					const tokenRes = await fetch(tokenUri.toString(), {
						method: "POST",
						headers: {
							"Content-Type": "application/json",
							Accept: "application/json",
						},
						body: JSON.stringify({
							code,
							client_id: authConfig.client.id,
							client_secret: authConfig.client.secret,
						}),
						signal: AbortSignal.timeout(OAUTH_FETCH_TIMEOUT_MS),
					});

					if (!tokenRes.ok) {
						return new Response("OAuth token exchange failed.", {
							status: 502,
						});
					}

					const rawJson: unknown = await tokenRes.json();
					const parsed = tokenResponseSchema.safeParse(rawJson);
					if (!parsed.success) {
						return new Response("Unauthorized", { status: 401 });
					}

					const responseBody = renderOAuthPopupHtml(
						"success",
						{ token: parsed.data.access_token, provider },
						allowedOrigin,
					);

					return new Response(responseBody, {
						status: 200,
						headers: {
							"Content-Type": "text/html; charset=utf-8",
							"Cache-Control": "no-store",
							"Set-Cookie": clearStateCookieHeader(
								allowedOrigin.startsWith("https:"),
							),
						},
					});
				} catch {
					return new Response("OAuth authentication failed.", {
						status: 502,
					});
				}
			},
		},
	},
});
