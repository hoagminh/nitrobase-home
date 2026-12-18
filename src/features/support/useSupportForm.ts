import { useLingui } from "@lingui/react";
import { useEffect, useRef, useState } from "react";

/**
 * Allowed topic keys for the support contact form.
 */
export type SupportTopicKey =
	| "vps_setup"
	| "cloud_sync"
	| "ssl_cloudflare"
	| "backups_migration"
	| "other";

/**
 * State shape for the Contact Support form.
 */
export type SupportFormState = {
	name: string;
	email: string;
	topic: SupportTopicKey;
	message: string;
	website: string;
};

const INITIAL_FORM_STATE: SupportFormState = {
	name: "",
	email: "",
	topic: "vps_setup",
	message: "",
	website: "",
};

const VALID_TOPICS: ReadonlySet<string> = new Set<SupportTopicKey>([
	"vps_setup",
	"cloud_sync",
	"ssl_cloudflare",
	"backups_migration",
	"other",
]);

/**
 * Narrowing guard for `SupportTopicKey`.
 */
export function isSupportTopicKey(
	value: string | null,
): value is SupportTopicKey {
	return value !== null && VALID_TOPICS.has(value);
}

/**
 * Manages Contact Support form state, validation, timeout-guarded `/api/support` submission,
 * and automatic reset timer cleanup on unmount or close.
 */
export function useSupportForm(onClose: () => void) {
	const { i18n } = useLingui();
	const [formData, setFormData] =
		useState<SupportFormState>(INITIAL_FORM_STATE);
	const [isSubmitting, setIsSubmitting] = useState(false);
	const [isSubmitted, setIsSubmitted] = useState(false);
	const [errorMessage, setErrorMessage] = useState<string | null>(null);
	const abortRef = useRef<AbortController | null>(null);
	const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

	useEffect(() => {
		return () => {
			abortRef.current?.abort();
			if (resetTimerRef.current !== null) {
				clearTimeout(resetTimerRef.current);
			}
		};
	}, []);

	const handleClose = () => {
		abortRef.current?.abort();
		if (resetTimerRef.current !== null) {
			clearTimeout(resetTimerRef.current);
			resetTimerRef.current = null;
		}
		setErrorMessage(null);
		onClose();
	};

	const handleSubmit = async (e: React.FormEvent) => {
		e.preventDefault();
		const trimmedName = formData.name.trim();
		const trimmedEmail = formData.email.trim();
		const trimmedMessage = formData.message.trim();

		if (!trimmedName || !trimmedEmail || trimmedMessage.length < 5) {
			setErrorMessage(
				i18n._(
					"Please enter your name, a valid email, and a message of at least 5 characters.",
				),
			);
			return;
		}

		abortRef.current?.abort();
		const controller = new AbortController();
		abortRef.current = controller;
		const timeoutId = setTimeout(() => controller.abort(), 10_000);

		setErrorMessage(null);
		setIsSubmitting(true);

		try {
			const response = await fetch("/api/support", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					name: trimmedName,
					email: trimmedEmail,
					topic: formData.topic,
					message: trimmedMessage,
					website: formData.website,
				}),
				signal: controller.signal,
			});

			if (!response.ok) {
				setErrorMessage(
					i18n._(
						"Unable to send your message right now. Please try again in a moment.",
					),
				);
				return;
			}

			setIsSubmitted(true);
			resetTimerRef.current = setTimeout(() => {
				setIsSubmitted(false);
				onClose();
				setFormData(INITIAL_FORM_STATE);
				resetTimerRef.current = null;
			}, 3000);
		} catch (error) {
			if (error instanceof DOMException && error.name === "AbortError") {
				setErrorMessage(
					i18n._("Request timed out. Please try again in a moment."),
				);
				return;
			}
			setErrorMessage(
				i18n._(
					"Network error while sending your message. Please check your connection and try again.",
				),
			);
		} finally {
			clearTimeout(timeoutId);
			setIsSubmitting(false);
		}
	};

	return {
		formData,
		setFormData,
		isSubmitting,
		isSubmitted,
		errorMessage,
		handleClose,
		handleSubmit,
	};
}
