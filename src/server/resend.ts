import { z } from "zod";

const RESEND_API_BASE = "https://api.resend.com";
const RESEND_TIMEOUT_MS = 10_000;

/**
 * Result returned by Resend adapter methods.
 */
export type ResendResult<T = undefined> =
	| { readonly ok: true; readonly data: T; readonly alreadyExists?: boolean }
	| { readonly ok: false; readonly status: number };

const broadcastResponseSchema = z.object({
	id: z.string().min(1),
});

/**
 * Runtime configuration for the Resend adapter.
 */
export type ResendConfig = {
	readonly apiKey: string;
	readonly segmentId?: string;
};

/**
 * Resolves Resend credentials from environment variables.
 */
export function getResendConfig(): ResendConfig | null {
	const apiKey = process.env.RESEND_API_KEY?.trim();
	if (!apiKey) return null;

	const segmentId =
		process.env.RESEND_SEGMENT_ID?.trim() ||
		process.env.RESEND_AUDIENCE_ID?.trim() ||
		undefined;

	return { apiKey, segmentId };
}

async function postToResend(
	apiKey: string,
	path: string,
	payload: Record<string, unknown>,
	idempotencyKey?: string,
): Promise<Response> {
	const headers: Record<string, string> = {
		Authorization: `Bearer ${apiKey}`,
		"Content-Type": "application/json",
	};
	if (idempotencyKey) {
		headers["Idempotency-Key"] = idempotencyKey;
	}

	return fetch(`${RESEND_API_BASE}${path}`, {
		method: "POST",
		headers,
		body: JSON.stringify(payload),
		signal: AbortSignal.timeout(RESEND_TIMEOUT_MS),
	});
}

/**
 * Adds a subscriber email to a Resend audience segment.
 */
export async function addResendContact(
	apiKey: string,
	segmentId: string,
	email: string,
	idempotencyKey?: string,
): Promise<ResendResult> {
	const res = await postToResend(
		apiKey,
		"/contacts",
		{
			email,
			unsubscribed: false,
			segments: [{ id: segmentId }],
		},
		idempotencyKey,
	);

	if (res.status === 409) {
		return { ok: true, data: undefined, alreadyExists: true };
	}
	if (!res.ok) {
		return { ok: false, status: res.status };
	}
	return { ok: true, data: undefined };
}

/**
 * Sends a transactional email via Resend.
 */
export async function sendResendEmail(
	apiKey: string,
	payload: Record<string, unknown>,
	idempotencyKey?: string,
): Promise<ResendResult> {
	const res = await postToResend(apiKey, "/emails", payload, idempotencyKey);
	if (!res.ok) {
		return { ok: false, status: res.status };
	}
	return { ok: true, data: undefined };
}

/**
 * Creates a Resend draft broadcast and validates its returned ID.
 */
export async function createResendDraftBroadcast(
	apiKey: string,
	payload: Record<string, unknown>,
	idempotencyKey?: string,
): Promise<ResendResult<{ id: string }>> {
	const res = await postToResend(
		apiKey,
		"/broadcasts",
		payload,
		idempotencyKey,
	);
	if (!res.ok) {
		return { ok: false, status: res.status };
	}

	const raw: unknown = await res.json();
	const parsed = broadcastResponseSchema.safeParse(raw);
	return {
		ok: true,
		data: { id: parsed.success ? parsed.data.id : "unknown" },
	};
}
