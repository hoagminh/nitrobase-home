import { useLingui } from "@lingui/react";
import { Text } from "@mantine/core";
import { ArrowRight, CheckCircle2, Loader2, Mail } from "lucide-react";
import { HoneypotField } from "#/components/shared/HoneypotField";
import { useNewsletterSubscribe } from "./useNewsletterSubscribe";

/**
 * Props for the footer newsletter subscription form.
 */
export type NewsletterFormProps = {
	readonly styles: Record<string, string>;
};

/**
 * Newsletter subscription column allowing visitors to subscribe to Nitrobase release emails.
 */
export function NewsletterForm({ styles }: NewsletterFormProps) {
	const { i18n } = useLingui();
	const {
		email,
		website,
		setWebsite,
		isSubscribing,
		isSubscribed,
		subscribeError,
		handleEmailChange,
		handleSubscribe,
	} = useNewsletterSubscribe();

	return (
		<div className={styles.newsletterCol}>
			<h4 className={styles.colTitle}>{i18n._("STAY UPDATED")}</h4>
			<div className={styles.newsletterTitle}>
				{i18n._("Get the latest updates")}
			</div>
			<p className={styles.newsletterDesc}>
				{i18n._(
					"Be the first to know about new features, product updates and more.",
				)}
			</p>

			{isSubscribed ? (
				<div className={styles.newsletterSuccess}>
					<CheckCircle2 size={18} className={styles.successIcon} />
					<Text size="sm" className={styles.successText}>
						{i18n._("Thank you for subscribing! Check your inbox.")}
					</Text>
				</div>
			) : (
				<>
					<form onSubmit={handleSubscribe} className={styles.newsletterForm}>
						<Mail size={16} className={styles.mailIcon} />
						<HoneypotField value={website} onChange={setWebsite} />
						<input
							id="newsletter-email"
							name="email"
							type="email"
							autoComplete="email"
							aria-label={i18n._("Enter your email")}
							placeholder={i18n._("Enter your email")}
							value={email}
							onChange={(e) => handleEmailChange(e.target.value)}
							className={styles.emailInput}
							disabled={isSubscribing}
							required
						/>
						<button
							type="submit"
							className={styles.arrowBtn}
							aria-label={i18n._("Subscribe")}
							disabled={isSubscribing}
						>
							{isSubscribing ? (
								<Loader2 size={16} className="animate-spin" />
							) : (
								<ArrowRight size={16} />
							)}
						</button>
					</form>
					{subscribeError && (
						<Text size="xs" c="red" mt={8} role="alert">
							{subscribeError}
						</Text>
					)}
				</>
			)}
		</div>
	);
}
