import { useLingui } from "@lingui/react";
import { useEffect, useRef, useState } from "react";

/**
 * Manages newsletter subscription state, timeout-guarded `/api/subscribe` submission,
 * and confirmation banner timer cleanup.
 */
export function useNewsletterSubscribe() {
	const { i18n } = useLingui();
	const [email, setEmail] = useState("");
	const [website, setWebsite] = useState("");
	const [isSubscribing, setIsSubscribing] = useState(false);
	const [isSubscribed, setIsSubscribed] = useState(false);
	const [subscribeError, setSubscribeError] = useState<string | null>(null);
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

	const handleEmailChange = (value: string) => {
		setEmail(value);
		if (subscribeError) setSubscribeError(null);
	};

	const handleSubscribe = async (e: React.FormEvent) => {
		e.preventDefault();
		const trimmedEmail = email.trim();
		if (!trimmedEmail || isSubscribing) return;

		abortRef.current?.abort();
		const controller = new AbortController();
		abortRef.current = controller;
		const timeoutId = setTimeout(() => controller.abort(), 10_000);

		setSubscribeError(null);
		setIsSubscribing(true);

		try {
			const response = await fetch("/api/subscribe", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					email: trimmedEmail,
					website,
				}),
				signal: controller.signal,
			});

			if (!response.ok) {
				setSubscribeError(
					i18n._("Could not subscribe right now. Please try again."),
				);
				return;
			}

			setIsSubscribed(true);
			setEmail("");
			setWebsite("");
			if (resetTimerRef.current !== null) {
				clearTimeout(resetTimerRef.current);
			}
			resetTimerRef.current = setTimeout(() => {
				setIsSubscribed(false);
				resetTimerRef.current = null;
			}, 5000);
		} catch (error) {
			if (error instanceof DOMException && error.name === "AbortError") {
				setSubscribeError(
					i18n._("Request timed out. Please try again in a moment."),
				);
				return;
			}
			setSubscribeError(
				i18n._("Network error. Please check your connection and try again."),
			);
		} finally {
			clearTimeout(timeoutId);
			setIsSubscribing(false);
		}
	};

	return {
		email,
		website,
		setWebsite,
		isSubscribing,
		isSubscribed,
		subscribeError,
		handleEmailChange,
		handleSubscribe,
	};
}
