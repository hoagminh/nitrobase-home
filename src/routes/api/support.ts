import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import {
	escapeHtml,
	jsonResponse,
	logServerError,
	parseEmailList,
	readBoundedText,
} from "#/server/http";
import { getResendConfig, sendResendEmail } from "#/server/resend";

const MAX_BODY_BYTES = 32_768;

const SUPPORT_TOPICS = {
	vps_setup: "VPS Bootstrap & SSH",
	cloud_sync: "Supabase Cloud Sync",
	ssl_cloudflare: "SSL & Cloudflare Tunnel",
	backups_migration: "Encrypted Backups & Migration",
	other: "General Question",
} as const;

type SupportTopicKey = keyof typeof SUPPORT_TOPICS;

const SUPPORT_TOPIC_KEYS = Object.keys(SUPPORT_TOPICS) as [
	SupportTopicKey,
	...SupportTopicKey[],
];

const supportRequestSchema = z.object({
	name: z.string().trim().min(1).max(100),
	email: z.email().trim().max(254),
	topic: z.enum(SUPPORT_TOPIC_KEYS).default("other"),
	message: z.string().trim().min(5).max(5000),
	website: z.string().max(200).optional(),
});

function buildSupportHtml(
	name: string,
	email: string,
	topicLabel: string,
	message: string,
): string {
	const safeName = escapeHtml(name);
	const safeEmail = escapeHtml(email);
	const safeTopic = escapeHtml(topicLabel);
	const safeMessage = escapeHtml(message).replaceAll("\n", "<br />");

	return `
		<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; color: #111827; line-height: 1.6;">
			<h2 style="margin: 0 0 16px; font-size: 18px;">New Nitrobase Support Inquiry</h2>
			<table style="width: 100%; border-collapse: collapse; margin-bottom: 16px; font-size: 14px;">
				<tr>
					<td style="padding: 6px 0; color: #6b7280; width: 80px;"><strong>Name:</strong></td>
					<td style="padding: 6px 0;">${safeName}</td>
				</tr>
				<tr>
					<td style="padding: 6px 0; color: #6b7280;"><strong>Email:</strong></td>
					<td style="padding: 6px 0;"><a href="mailto:${safeEmail}">${safeEmail}</a></td>
				</tr>
				<tr>
					<td style="padding: 6px 0; color: #6b7280;"><strong>Topic:</strong></td>
					<td style="padding: 6px 0;">${safeTopic}</td>
				</tr>
			</table>
			<div style="padding: 14px 16px; background: #f9fafb; border: 1px solid #e5e7eb; border-radius: 8px; font-size: 14px;">
				${safeMessage}
			</div>
		</div>
	`;
}

export const Route = createFileRoute("/api/support")({
	server: {
		handlers: {
			POST: async ({ request }) => {
				const requestId = crypto.randomUUID();
				const bodyResult = await readBoundedText(request, MAX_BODY_BYTES);
				if (!bodyResult.ok) {
					const status = bodyResult.reason === "too_large" ? 413 : 400;
					return jsonResponse(
						{ ok: false, error: "Invalid request payload." },
						status,
					);
				}

				let rawBody: unknown;
				try {
					rawBody = JSON.parse(bodyResult.text);
				} catch {
					return jsonResponse(
						{ ok: false, error: "Invalid JSON payload." },
						400,
					);
				}

				const parsed = supportRequestSchema.safeParse(rawBody);
				if (!parsed.success) {
					return jsonResponse(
						{ ok: false, error: "Please fill in all required fields." },
						400,
					);
				}

				const { name, email, topic, message, website } = parsed.data;
				if (website && website.trim().length > 0) {
					return jsonResponse({ ok: true });
				}

				const resendConfig = getResendConfig();
				if (!resendConfig) {
					logServerError("support", requestId, "missing_config");
					return jsonResponse(
						{ ok: false, error: "Support email service is not configured." },
						500,
					);
				}

				const fromEmail =
					process.env.SUPPORT_FROM_EMAIL?.trim() ||
					"Nitrobase Support <noreply@nitrobase.app>";
				const toEmails = parseEmailList(
					process.env.SUPPORT_TO_EMAIL,
					"support@nitrobase.app",
				);
				const topicLabel = SUPPORT_TOPICS[topic];
				const textBody = [
					`Name: ${name}`,
					`Email: ${email}`,
					`Topic: ${topicLabel}`,
					"",
					message,
				].join("\n");

				try {
					const result = await sendResendEmail(
						resendConfig.apiKey,
						{
							from: fromEmail,
							to: toEmails,
							reply_to: email,
							subject: `[Nitrobase Support] ${topicLabel} — ${name}`,
							text: textBody,
							html: buildSupportHtml(name, email, topicLabel, message),
						},
						`support-${requestId}`,
					);

					if (!result.ok) {
						logServerError("support", requestId, "resend_api_error", {
							status: result.status,
						});
						return jsonResponse(
							{ ok: false, error: "Failed to deliver support message." },
							502,
						);
					}

					return jsonResponse({ ok: true });
				} catch {
					logServerError("support", requestId, "resend_request_exception");
					return jsonResponse(
						{ ok: false, error: "Failed to deliver support message." },
						502,
					);
				}
			},
		},
	},
});
