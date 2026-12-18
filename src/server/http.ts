/**
 * Builds a JSON HTTP response with `Content-Type: application/json`.
 */
export function jsonResponse(
	body: Record<string, unknown>,
	status = 200,
): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "Content-Type": "application/json" },
	});
}

/**
 * Escapes HTML special characters for safe interpolation into HTML templates.
 */
export function escapeHtml(value: string): string {
	return value
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;")
		.replaceAll("'", "&#39;");
}

/**
 * Result of reading an HTTP request body with a strict byte-size cap.
 */
export type BoundedBodyResult =
	| { readonly ok: true; readonly text: string }
	| { readonly ok: false; readonly reason: "too_large" | "read_error" };

/**
 * Reads a request body as UTF-8 text while enforcing a maximum byte limit.
 */
export async function readBoundedText(
	request: Request,
	maxBytes: number,
): Promise<BoundedBodyResult> {
	const contentLength = request.headers.get("content-length");
	if (contentLength) {
		const declared = Number(contentLength);
		if (Number.isFinite(declared) && declared > maxBytes) {
			return { ok: false, reason: "too_large" };
		}
	}

	if (!request.body) {
		return { ok: true, text: "" };
	}

	const reader = request.body.getReader();
	const decoder = new TextDecoder();
	let totalBytes = 0;
	let text = "";

	try {
		while (true) {
			const { done, value } = await reader.read();
			if (done) break;
			totalBytes += value.byteLength;
			if (totalBytes > maxBytes) {
				await reader.cancel();
				return { ok: false, reason: "too_large" };
			}
			text += decoder.decode(value, { stream: true });
		}
		text += decoder.decode();
		return { ok: true, text };
	} catch {
		return { ok: false, reason: "read_error" };
	}
}

/**
 * Splits a comma-separated list of email addresses into trimmed, non-empty values.
 */
export function parseEmailList(
	raw: string | undefined,
	fallback: string,
): string[] {
	return (raw?.trim() || fallback)
		.split(",")
		.map((addr) => addr.trim())
		.filter(Boolean);
}

/**
 * Emits a structured JSON log entry without leaking secrets or PII.
 */
export function logServerError(
	scope: string,
	requestId: string,
	event: string,
	meta?: Record<string, string | number | boolean | undefined>,
): void {
	console.error(
		JSON.stringify({
			level: "error",
			scope,
			requestId,
			event,
			timestamp: new Date().toISOString(),
			...meta,
		}),
	);
}
