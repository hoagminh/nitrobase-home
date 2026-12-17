import { createFileRoute } from "@tanstack/react-router";
import z from "zod";

const SUPPORT_TOPICS = {
	vps_setup: "VPS Bootstrap & SSH",
	cloud_sync: "Supabase Cloud Sync",
	ssl_cloudflare: "SSL & Cloudflare Tunnel",
	backups_migration: "Encrypted Backups & Migration",
	other: "General Question",
} as const;

const supportRequestSchema = z.object({
	name: z.string().trim().min(1).max(100),
	email: z.string().trim().email().max(254),
	topic: z
		.enum([
			"vps_setup",
			"cloud_sync",
			"ssl_cloudflare",
			"backups_migration",
			"other",
		])
		.default("other"),
	message: z.string().trim().min(5).max(5000),
	website: z.string().max(200).optional(),
});

function escapeHtml(value: string): string {
	return value
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;")
		.replaceAll("'", "&#39;");
}

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "Content-Type": "application/json" },
	});
}

export const Route = createFileRoute("/api/support")({
	server: {
		handlers: {
			POST: async ({ request }) => {
				let rawBody: unknown;
				try {
					rawBody = await request.json();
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

				// Silently accept honeypot triggers without calling Resend.
				if (website && website.trim().length > 0) {
					return jsonResponse({ ok: true });
				}

				const apiKey = process.env.RESEND_API_KEY?.trim();
				if (!apiKey) {
					console.error(
						"[support] Missing RESEND_API_KEY environment variable.",
					);
					return jsonResponse(
						{ ok: false, error: "Support email service is not configured." },
						500,
					);
				}

				const fromEmail =
					process.env.SUPPORT_FROM_EMAIL?.trim() ||
					"Nitrobase Support <noreply@nitrobase.app>";
				const toRaw =
					process.env.SUPPORT_TO_EMAIL?.trim() || "support@nitrobase.app";
				const toEmails = toRaw
					.split(",")
					.map((addr) => addr.trim())
					.filter(Boolean);

				const topicLabel = SUPPORT_TOPICS[topic];
				const safeName = escapeHtml(name);
				const safeEmail = escapeHtml(email);
				const safeTopic = escapeHtml(topicLabel);
				const safeMessage = escapeHtml(message).replaceAll("\n", "<br />");

				const textBody = [
					`Name: ${name}`,
					`Email: ${email}`,
					`Topic: ${topicLabel}`,
					"",
					message,
				].join("\n");

				const htmlBody = `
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

				try {
					const resendRes = await fetch("https://api.resend.com/emails", {
						method: "POST",
						headers: {
							Authorization: `Bearer ${apiKey}`,
							"Content-Type": "application/json",
						},
						body: JSON.stringify({
							from: fromEmail,
							to: toEmails,
							reply_to: email,
							subject: `[Nitrobase Support] ${topicLabel} — ${name}`,
							text: textBody,
							html: htmlBody,
						}),
					});

					if (!resendRes.ok) {
						const errText = await resendRes.text();
						console.error(
							"[support] Resend API error:",
							resendRes.status,
							errText,
						);
						return jsonResponse(
							{ ok: false, error: "Failed to deliver support message." },
							502,
						);
					}

					return jsonResponse({ ok: true });
				} catch (error) {
					console.error("[support] Failed to call Resend API:", error);
					return jsonResponse(
						{ ok: false, error: "Failed to deliver support message." },
						502,
					);
				}
			},
		},
	},
});
