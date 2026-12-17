import { createFileRoute } from "@tanstack/react-router";
import z from "zod";

const subscribeSchema = z.object({
	email: z.string().trim().toLowerCase().email().max(254),
	website: z.string().max(200).optional(),
});

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "Content-Type": "application/json" },
	});
}

export const Route = createFileRoute("/api/subscribe")({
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

				const parsed = subscribeSchema.safeParse(rawBody);
				if (!parsed.success) {
					return jsonResponse(
						{ ok: false, error: "Please enter a valid email address." },
						400,
					);
				}

				const { email, website } = parsed.data;

				// Silently accept honeypot triggers without calling Resend.
				if (website && website.trim().length > 0) {
					return jsonResponse({ ok: true });
				}

				const apiKey = process.env.RESEND_API_KEY?.trim();
				const segmentId =
					process.env.RESEND_SEGMENT_ID?.trim() ||
					process.env.RESEND_AUDIENCE_ID?.trim();

				if (!apiKey || !segmentId) {
					console.error(
						"[subscribe] Missing RESEND_API_KEY or RESEND_SEGMENT_ID environment variable.",
					);
					return jsonResponse(
						{
							ok: false,
							error: "Subscription service is not configured.",
						},
						500,
					);
				}

				const fromEmail =
					process.env.UPDATES_FROM_EMAIL?.trim() ||
					process.env.SUPPORT_FROM_EMAIL?.trim() ||
					"Nitrobase <updates@nitrobase.app>";

				try {
					const contactRes = await fetch("https://api.resend.com/contacts", {
						method: "POST",
						headers: {
							Authorization: `Bearer ${apiKey}`,
							"Content-Type": "application/json",
						},
						body: JSON.stringify({
							email,
							unsubscribed: false,
							segments: [{ id: segmentId }],
						}),
					});

					if (contactRes.status === 409) {
						return jsonResponse({ ok: true, alreadySubscribed: true });
					}

					if (!contactRes.ok) {
						const errText = await contactRes.text();
						console.error(
							"[subscribe] Resend contacts API error:",
							contactRes.status,
							errText,
						);
						return jsonResponse(
							{ ok: false, error: "Failed to subscribe right now." },
							502,
						);
					}

					// Send welcome email (best-effort; contact is already saved).
					const welcomeTemplateId =
						process.env.RESEND_WELCOME_TEMPLATE_ID?.trim();
					const welcomePayload = welcomeTemplateId
						? {
								from: fromEmail,
								to: [email],
								subject: "You're subscribed to Nitrobase release updates",
								template: {
									id: welcomeTemplateId,
								},
							}
						: {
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
									"- Discord Community: https://discord.gg/MAxGYSTFY",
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
												<li><a href="https://discord.gg/MAxGYSTFY" style="color: #111827;">Discord Community</a></li>
											</ul>
										</div>
										<p style="margin: 16px 0 0; font-size: 13px; color: #6b7280;">
											You can unsubscribe in one click from any release email.
										</p>
									</div>
								`,
							};

					const welcomeRes = await fetch("https://api.resend.com/emails", {
						method: "POST",
						headers: {
							Authorization: `Bearer ${apiKey}`,
							"Content-Type": "application/json",
						},
						body: JSON.stringify(welcomePayload),
					});

					if (!welcomeRes.ok) {
						const errText = await welcomeRes.text();
						console.error(
							"[subscribe] Welcome email failed:",
							welcomeRes.status,
							errText,
						);
					}

					return jsonResponse({ ok: true });
				} catch (error) {
					console.error("[subscribe] Resend request failed:", error);
					return jsonResponse(
						{ ok: false, error: "Failed to subscribe right now." },
						502,
					);
				}
			},
		},
	},
});
