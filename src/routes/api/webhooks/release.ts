import { createFileRoute } from "@tanstack/react-router";
import z from "zod";

const githubReleasePayloadSchema = z.object({
	action: z.string(),
	repository: z
		.object({
			full_name: z.string().optional(),
		})
		.optional(),
	release: z.object({
		tag_name: z.string().min(1),
		name: z.string().nullable().optional(),
		body: z.string().nullable().optional(),
		html_url: z.string().url(),
		draft: z.boolean().default(false),
		prerelease: z.boolean().default(false),
	}),
});

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "Content-Type": "application/json" },
	});
}

function escapeHtml(value: string): string {
	return value
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;")
		.replaceAll("'", "&#39;");
}

function renderInlineMarkdown(escaped: string): string {
	return escaped
		.replaceAll(
			/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
			'<a href="$2" style="color: #111827; text-decoration: underline;">$1</a>',
		)
		.replaceAll(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
		.replaceAll(
			/`([^`]+)`/g,
			'<code style="background: #f3f4f6; padding: 2px 5px; border-radius: 4px; font-size: 13px;">$1</code>',
		);
}

function renderReleaseNotesHtml(markdown: string): string {
	const lines = markdown.replaceAll("\r\n", "\n").split("\n");
	const blocks: string[] = [];
	let inList = false;

	const closeList = () => {
		if (inList) {
			blocks.push("</ul>");
			inList = false;
		}
	};

	for (const rawLine of lines) {
		const line = rawLine.trim();
		if (!line) {
			closeList();
			continue;
		}

		const headingMatch = /^(#{1,3})\s+(.+)$/.exec(line);
		if (headingMatch) {
			closeList();
			const text = renderInlineMarkdown(escapeHtml(headingMatch[2]));
			blocks.push(
				`<h3 style="margin: 18px 0 8px; font-size: 16px; color: #111827;">${text}</h3>`,
			);
			continue;
		}

		const bulletMatch = /^[-*]\s+(.+)$/.exec(line);
		if (bulletMatch) {
			if (!inList) {
				blocks.push(
					'<ul style="margin: 8px 0 14px; padding-left: 20px; color: #374151; font-size: 14px;">',
				);
				inList = true;
			}
			const text = renderInlineMarkdown(escapeHtml(bulletMatch[1]));
			blocks.push(`<li style="margin: 4px 0;">${text}</li>`);
			continue;
		}

		closeList();
		const text = renderInlineMarkdown(escapeHtml(line));
		blocks.push(
			`<p style="margin: 0 0 12px; color: #374151; font-size: 14px;">${text}</p>`,
		);
	}

	closeList();
	return blocks.join("\n");
}

async function verifyGitHubSignature(
	payloadText: string,
	signatureHeader: string | null,
	secret: string,
): Promise<boolean> {
	if (!signatureHeader || !signatureHeader.startsWith("sha256=")) {
		return false;
	}

	const encoder = new TextEncoder();
	const key = await crypto.subtle.importKey(
		"raw",
		encoder.encode(secret),
		{ name: "HMAC", hash: "SHA-256" },
		false,
		["sign"],
	);
	const mac = await crypto.subtle.sign(
		"HMAC",
		key,
		encoder.encode(payloadText),
	);
	const expectedHex = Array.from(new Uint8Array(mac))
		.map((b) => b.toString(16).padStart(2, "0"))
		.join("");
	const providedHex = signatureHeader.slice("sha256=".length).toLowerCase();

	if (expectedHex.length !== providedHex.length) {
		return false;
	}

	let diff = 0;
	for (let i = 0; i < expectedHex.length; i++) {
		diff |= expectedHex.charCodeAt(i) ^ providedHex.charCodeAt(i);
	}
	return diff === 0;
}

export const Route = createFileRoute("/api/webhooks/release")({
	server: {
		handlers: {
			POST: async ({ request }) => {
				const webhookSecret = process.env.GITHUB_RELEASE_WEBHOOK_SECRET?.trim();
				if (!webhookSecret) {
					console.error(
						"[webhooks/release] Missing GITHUB_RELEASE_WEBHOOK_SECRET.",
					);
					return jsonResponse(
						{ ok: false, error: "Release webhook is not configured." },
						500,
					);
				}

				const rawText = await request.text();
				const signature = request.headers.get("x-hub-signature-256");
				const valid = await verifyGitHubSignature(
					rawText,
					signature,
					webhookSecret,
				);

				if (!valid) {
					return jsonResponse(
						{ ok: false, error: "Invalid webhook signature." },
						401,
					);
				}

				const event = request.headers.get("x-github-event");
				if (event === "ping") {
					return jsonResponse({ ok: true, event: "ping" });
				}

				if (event !== "release") {
					return jsonResponse({
						ok: true,
						skipped: true,
						reason: `Ignored event: ${event ?? "unknown"}`,
					});
				}

				let jsonBody: unknown;
				try {
					jsonBody = JSON.parse(rawText);
				} catch {
					return jsonResponse(
						{ ok: false, error: "Invalid JSON payload." },
						400,
					);
				}

				const parsed = githubReleasePayloadSchema.safeParse(jsonBody);
				if (!parsed.success) {
					return jsonResponse(
						{ ok: false, error: "Unexpected release payload." },
						400,
					);
				}

				const { action, release } = parsed.data;
				if (action !== "published") {
					return jsonResponse({
						ok: true,
						skipped: true,
						reason: `Ignored action: ${action}`,
					});
				}

				if (release.draft || release.prerelease) {
					return jsonResponse({
						ok: true,
						skipped: true,
						reason: "Draft and pre-release versions are skipped.",
					});
				}

				const apiKey = process.env.RESEND_API_KEY?.trim();
				const segmentId =
					process.env.RESEND_SEGMENT_ID?.trim() ||
					process.env.RESEND_AUDIENCE_ID?.trim();
				if (!apiKey || !segmentId) {
					console.error(
						"[webhooks/release] Missing RESEND_API_KEY or RESEND_SEGMENT_ID.",
					);
					return jsonResponse(
						{ ok: false, error: "Resend broadcast service is not configured." },
						500,
					);
				}

				const fromEmail =
					process.env.UPDATES_FROM_EMAIL?.trim() ||
					process.env.SUPPORT_FROM_EMAIL?.trim() ||
					"Nitrobase <updates@nitrobase.app>";

				const tag = release.tag_name;
				const title = release.name?.trim() || `Nitrobase ${tag}`;
				const notesText =
					release.body?.trim() ||
					"A new stable release of Nitrobase is now available.";
				const notesHtml = renderReleaseNotesHtml(notesText);
				const safeTitle = escapeHtml(title);
				const safeUrl = escapeHtml(release.html_url);

				const broadcastText = [
					`${title} is now available!`,
					"",
					notesText,
					"",
					`Release notes: ${release.html_url}`,
					"Upgrade guide: https://nitrobase.app/docs/maintenance/upgrading",
					"",
					"Unsubscribe: {{{RESEND_UNSUBSCRIBE_URL}}}",
				].join("\n");

				const broadcastHtml = `
					<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 620px; color: #111827; line-height: 1.6;">
						<p style="margin: 0 0 6px; font-size: 12px; font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; color: #6b7280;">
							NITROBASE RELEASE
						</p>
						<h1 style="margin: 0 0 16px; font-size: 22px; color: #111827;">${safeTitle}</h1>
						<div style="padding: 16px 18px; background: #f9fafb; border: 1px solid #e5e7eb; border-radius: 10px; margin-bottom: 20px;">
							${notesHtml}
						</div>
						<p style="margin: 0 0 24px;">
							<a href="${safeUrl}" style="display: inline-block; padding: 10px 18px; background: #111827; color: #ffffff; text-decoration: none; border-radius: 6px; font-size: 14px; font-weight: 600; margin-right: 10px;">
								View Release on GitHub
							</a>
							<a href="https://nitrobase.app/docs/maintenance/upgrading" style="display: inline-block; padding: 10px 18px; background: #ffffff; color: #111827; text-decoration: none; border: 1px solid #d1d5db; border-radius: 6px; font-size: 14px; font-weight: 600;">
								Upgrade Guide
							</a>
						</p>
						<hr style="border: none; border-top: 1px solid #e5e7eb; margin: 24px 0 16px;" />
						<p style="margin: 0; font-size: 12px; color: #6b7280;">
							You received this email because you subscribed to Nitrobase release updates.
							<a href="{{{RESEND_UNSUBSCRIBE_URL}}}" style="color: #6b7280;">Unsubscribe</a>
						</p>
					</div>
				`;

				try {
					const broadcastRes = await fetch(
						"https://api.resend.com/broadcasts",
						{
							method: "POST",
							headers: {
								Authorization: `Bearer ${apiKey}`,
								"Content-Type": "application/json",
							},
							body: JSON.stringify({
								segment_id: segmentId,
								from: fromEmail,
								name: `Nitrobase ${tag} Release`,
								subject: `${title} is now available`,
								html: broadcastHtml,
								text: broadcastText,
								send: false,
							}),
						},
					);

					if (!broadcastRes.ok) {
						const errText = await broadcastRes.text();
						console.error(
							"[webhooks/release] Resend broadcast API error:",
							broadcastRes.status,
							errText,
						);
						return jsonResponse(
							{ ok: false, error: "Failed to create draft broadcast." },
							502,
						);
					}

					const broadcastData = (await broadcastRes.json()) as { id?: string };
					const broadcastId = broadcastData.id ?? "unknown";

					// Notify admin that a new draft broadcast is ready to review & send.
					const adminToRaw =
						process.env.SUPPORT_TO_EMAIL?.trim() || "support@nitrobase.app";
					const adminEmails = adminToRaw
						.split(",")
						.map((addr) => addr.trim())
						.filter(Boolean);

					if (adminEmails.length > 0) {
						const notifyRes = await fetch("https://api.resend.com/emails", {
							method: "POST",
							headers: {
								Authorization: `Bearer ${apiKey}`,
								"Content-Type": "application/json",
							},
							body: JSON.stringify({
								from: fromEmail,
								to: adminEmails,
								subject: `[Action Required] Draft broadcast ready for ${title}`,
								text: [
									`A new draft release broadcast was created on Resend for ${title} (${tag}).`,
									"",
									`Broadcast ID: ${broadcastId}`,
									`GitHub Release: ${release.html_url}`,
									"Review and send on Resend: https://resend.com/broadcasts",
								].join("\n"),
								html: `
									<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; color: #111827; line-height: 1.6;">
										<h2 style="margin: 0 0 12px; font-size: 18px;">Draft Broadcast Ready: ${safeTitle}</h2>
										<p style="margin: 0 0 12px; font-size: 14px; color: #374151;">
											A draft broadcast has been created for release <strong>${escapeHtml(tag)}</strong> (ID: <code>${escapeHtml(broadcastId)}</code>).
										</p>
										<p style="margin: 0 0 16px;">
											<a href="https://resend.com/broadcasts" style="display: inline-block; padding: 10px 16px; background: #111827; color: #ffffff; text-decoration: none; border-radius: 6px; font-size: 14px; font-weight: 600;">
												Review &amp; Send on Resend
											</a>
										</p>
										<p style="margin: 0; font-size: 13px; color: #6b7280;">
											Release link: <a href="${safeUrl}" style="color: #6b7280;">${safeUrl}</a>
										</p>
									</div>
								`,
							}),
						});

						if (!notifyRes.ok) {
							console.error(
								"[webhooks/release] Admin notification email failed:",
								notifyRes.status,
								await notifyRes.text(),
							);
						}
					}

					return jsonResponse({
						ok: true,
						draft: true,
						broadcastId,
						tag,
					});
				} catch (error) {
					console.error("[webhooks/release] Resend request failed:", error);
					return jsonResponse(
						{ ok: false, error: "Failed to create draft broadcast." },
						502,
					);
				}
			},
		},
	},
});
