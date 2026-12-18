import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { timingSafeEqualStrings } from "#/libs/auth";
import {
	escapeHtml,
	jsonResponse,
	logServerError,
	parseEmailList,
	readBoundedText,
} from "#/server/http";
import {
	createResendDraftBroadcast,
	getResendConfig,
	sendResendEmail,
} from "#/server/resend";

const MAX_WEBHOOK_BYTES = 262_144;

const httpUrlSchema = z.url().refine(
	(value) => {
		const protocol = new URL(value).protocol;
		return protocol === "https:" || protocol === "http:";
	},
	{ message: "URL must use http or https protocol." },
);

const githubReleasePayloadSchema = z.object({
	action: z.string(),
	release: z.object({
		tag_name: z.string().min(1),
		name: z.string().nullable().optional(),
		body: z.string().nullable().optional(),
		html_url: httpUrlSchema,
		draft: z.boolean().default(false),
		prerelease: z.boolean().default(false),
	}),
});

/**
 * Renders safe inline Markdown formatting (links, bold, inline code) on pre-escaped HTML.
 */
export function renderInlineMarkdown(escaped: string): string {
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

/**
 * Converts GitHub release notes Markdown into email-safe HTML blocks.
 */
export function renderReleaseNotesHtml(markdown: string): string {
	const lines = markdown.replaceAll("\r\n", "\n").split("\n");
	const blocks: string[] = [];
	let inList = false;

	const openList = () => {
		if (inList) return;
		blocks.push(
			'<ul style="margin: 8px 0 14px; padding-left: 20px; color: #374151; font-size: 14px;">',
		);
		inList = true;
	};

	const closeList = () => {
		if (!inList) return;
		blocks.push("</ul>");
		inList = false;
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
			openList();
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

/**
 * Verifies a GitHub `X-Hub-Signature-256` HMAC-SHA256 webhook signature in constant time.
 */
export async function verifyGitHubSignature(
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

	return timingSafeEqualStrings(expectedHex, providedHex);
}

function buildBroadcastContent(
	title: string,
	notesText: string,
	releaseUrl: string,
): { text: string; html: string } {
	const safeTitle = escapeHtml(title);
	const safeUrl = escapeHtml(releaseUrl);
	const notesHtml = renderReleaseNotesHtml(notesText);

	const text = [
		`${title} is now available!`,
		"",
		notesText,
		"",
		`Release notes: ${releaseUrl}`,
		"Upgrade guide: https://nitrobase.app/docs/maintenance/upgrading",
		"",
		"Unsubscribe: {{{RESEND_UNSUBSCRIBE_URL}}}",
	].join("\n");

	const html = `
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

	return { text, html };
}

function buildAdminNotifyPayload(
	fromEmail: string,
	adminEmails: string[],
	title: string,
	tag: string,
	broadcastId: string,
	releaseUrl: string,
): Record<string, unknown> {
	const safeTitle = escapeHtml(title);
	const safeUrl = escapeHtml(releaseUrl);

	return {
		from: fromEmail,
		to: adminEmails,
		subject: `[Action Required] Draft broadcast ready for ${title}`,
		text: [
			`A new draft release broadcast was created on Resend for ${title} (${tag}).`,
			"",
			`Broadcast ID: ${broadcastId}`,
			`GitHub Release: ${releaseUrl}`,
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
	};
}

export const Route = createFileRoute("/api/webhooks/release")({
	server: {
		handlers: {
			POST: async ({ request }) => {
				const requestId =
					request.headers.get("x-github-delivery")?.trim() ||
					crypto.randomUUID();

				const webhookSecret = process.env.GITHUB_RELEASE_WEBHOOK_SECRET?.trim();
				if (!webhookSecret) {
					logServerError("webhooks/release", requestId, "missing_secret");
					return jsonResponse(
						{ ok: false, error: "Release webhook is not configured." },
						500,
					);
				}

				const bodyResult = await readBoundedText(request, MAX_WEBHOOK_BYTES);
				if (!bodyResult.ok) {
					const status = bodyResult.reason === "too_large" ? 413 : 400;
					return jsonResponse(
						{ ok: false, error: "Invalid webhook payload." },
						status,
					);
				}

				const signature = request.headers.get("x-hub-signature-256");
				const valid = await verifyGitHubSignature(
					bodyResult.text,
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
					jsonBody = JSON.parse(bodyResult.text);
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

				const resendConfig = getResendConfig();
				if (!resendConfig || !resendConfig.segmentId) {
					logServerError(
						"webhooks/release",
						requestId,
						"missing_resend_config",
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
				const broadcast = buildBroadcastContent(
					title,
					notesText,
					release.html_url,
				);

				try {
					const broadcastResult = await createResendDraftBroadcast(
						resendConfig.apiKey,
						{
							segment_id: resendConfig.segmentId,
							from: fromEmail,
							name: `Nitrobase ${tag} Release`,
							subject: `${title} is now available`,
							html: broadcast.html,
							text: broadcast.text,
							send: false,
						},
						`release-broadcast-${requestId}`,
					);

					if (!broadcastResult.ok) {
						logServerError("webhooks/release", requestId, "broadcast_failed", {
							status: broadcastResult.status,
						});
						return jsonResponse(
							{ ok: false, error: "Failed to create draft broadcast." },
							502,
						);
					}

					const broadcastId = broadcastResult.data.id;
					const adminEmails = parseEmailList(
						process.env.SUPPORT_TO_EMAIL,
						"support@nitrobase.app",
					);
					let adminNotified = false;

					if (adminEmails.length > 0) {
						const notifyResult = await sendResendEmail(
							resendConfig.apiKey,
							buildAdminNotifyPayload(
								fromEmail,
								adminEmails,
								title,
								tag,
								broadcastId,
								release.html_url,
							),
							`release-notify-${requestId}`,
						);
						adminNotified = notifyResult.ok;
						if (!notifyResult.ok) {
							logServerError(
								"webhooks/release",
								requestId,
								"admin_notify_failed",
								{
									status: notifyResult.status,
								},
							);
						}
					}

					return jsonResponse({
						ok: true,
						draft: true,
						broadcastId,
						tag,
						adminNotified,
					});
				} catch {
					logServerError(
						"webhooks/release",
						requestId,
						"resend_request_exception",
					);
					return jsonResponse(
						{ ok: false, error: "Failed to create draft broadcast." },
						502,
					);
				}
			},
		},
	},
});
