import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { jsonResponse, logServerError, readBoundedText } from "#/server/http";
import {
	addResendContact,
	getResendConfig,
	sendResendEmail,
} from "#/server/resend";

const MAX_BODY_BYTES = 16_384;

const subscribeSchema = z.object({
	email: z.email().trim().toLowerCase().max(254),
	website: z.string().max(200).optional(),
});

function buildWelcomePayload(
	fromEmail: string,
	email: string,
): Record<string, unknown> {
	const welcomeTemplateId = process.env.RESEND_WELCOME_TEMPLATE_ID?.trim();
	if (welcomeTemplateId) {
		return {
			from: fromEmail,
			to: [email],
			subject: "You're subscribed to Nitrobase release updates",
			template: { id: welcomeTemplateId },
		};
	}

	return {
		from: fromEmail,
		to: [email],
		subject: "You're subscribed to Nitrobase release updates",
		text: [
			"Thanks for subscribing to Nitrobase updates!",
			"",
			"We'll email you whenever a new stable version of Nitrobase is released — with key highlights and upgrade notes, no spam.",
			"",
			"Useful links:",
			"- Documentation: https://nitrobase.app/docs",
			"- GitHub Releases: https://github.com/AydenGroup/nitrobase/releases",
			"- Discord Community: https://discord.gg/C6vPwEpNV7",
			"",
			"— The Nitrobase Team",
		].join("\n"),
		html: `
			<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; color: #111827; line-height: 1.6;">
				<h2 style="margin: 0 0 12px; font-size: 20px;">Welcome to Nitrobase Updates</h2>
				<p style="margin: 0 0 16px; font-size: 15px; color: #374151;">
					Thanks for subscribing! We'll send you a concise email whenever a new stable version of <strong>Nitrobase</strong> is released — covering new features, security updates, and upgrade notes.
				</p>
				<div style="margin: 20px 0; padding: 14px 16px; background: #f9fafb; border: 1px solid #e5e7eb; border-radius: 8px; font-size: 14px;">
					<p style="margin: 0 0 8px;"><strong>Quick links:</strong></p>
					<ul style="margin: 0; padding-left: 18px;">
						<li><a href="https://nitrobase.app/docs" style="color: #111827;">Documentation</a></li>
						<li><a href="https://github.com/AydenGroup/nitrobase/releases" style="color: #111827;">GitHub Releases</a></li>
						<li><a href="https://discord.gg/C6vPwEpNV7" style="color: #111827;">Discord Community</a></li>
					</ul>
				</div>
				<p style="margin: 16px 0 0; font-size: 13px; color: #6b7280;">
					You can unsubscribe in one click from any release email.
				</p>
			</div>
		`,
	};
}

export const Route = createFileRoute("/api/subscribe")({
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

				const parsed = subscribeSchema.safeParse(rawBody);
				if (!parsed.success) {
					return jsonResponse(
						{ ok: false, error: "Please enter a valid email address." },
						400,
					);
				}

				const { email, website } = parsed.data;
				if (website && website.trim().length > 0) {
					return jsonResponse({ ok: true });
				}

				const resendConfig = getResendConfig();
				if (!resendConfig || !resendConfig.segmentId) {
					logServerError("subscribe", requestId, "missing_config");
					return jsonResponse(
						{ ok: false, error: "Subscription service is not configured." },
						500,
					);
				}

				const fromEmail =
					process.env.UPDATES_FROM_EMAIL?.trim() ||
					process.env.SUPPORT_FROM_EMAIL?.trim() ||
					"Nitrobase <updates@nitrobase.app>";

				try {
					const contactResult = await addResendContact(
						resendConfig.apiKey,
						resendConfig.segmentId,
						email,
						`subscribe-contact-${requestId}`,
					);

					if (!contactResult.ok) {
						logServerError("subscribe", requestId, "resend_contacts_failed", {
							status: contactResult.status,
						});
						return jsonResponse(
							{ ok: false, error: "Failed to subscribe right now." },
							502,
						);
					}

					if (contactResult.alreadyExists) {
						return jsonResponse({ ok: true, alreadySubscribed: true });
					}

					const welcomeResult = await sendResendEmail(
						resendConfig.apiKey,
						buildWelcomePayload(fromEmail, email),
						`subscribe-welcome-${requestId}`,
					);

					if (!welcomeResult.ok) {
						logServerError("subscribe", requestId, "welcome_email_failed", {
							status: welcomeResult.status,
						});
						return jsonResponse({ ok: true, welcomeEmailDelivered: false });
					}

					return jsonResponse({ ok: true, welcomeEmailDelivered: true });
				} catch {
					logServerError("subscribe", requestId, "resend_request_exception");
					return jsonResponse(
						{ ok: false, error: "Failed to subscribe right now." },
						502,
					);
				}
			},
		},
	},
});
