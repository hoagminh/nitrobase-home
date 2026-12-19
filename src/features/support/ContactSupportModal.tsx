import { useLingui } from "@lingui/react";
import {
	Alert,
	Button,
	Group,
	Modal,
	Select,
	Stack,
	Text,
	Textarea,
	TextInput,
} from "@mantine/core";
import {
	AlertCircle,
	CheckCircle2,
	Mail,
	MessageSquare,
	Send,
} from "lucide-react";
import { HoneypotField } from "#/components/shared/HoneypotField";
import styles from "./ContactSupportModal.module.css";
import { isSupportTopicKey, useSupportForm } from "./useSupportForm";

/**
 * Props for the Contact Support modal dialog.
 */
export type ContactSupportModalProps = {
	readonly opened: boolean;
	readonly onClose: () => void;
};

/**
 * Modal dialog allowing visitors to submit a support inquiry to `/api/support`.
 */
export function ContactSupportModal({
	opened,
	onClose,
}: ContactSupportModalProps) {
	const { i18n } = useLingui();
	const {
		formData,
		setFormData,
		isSubmitting,
		isSubmitted,
		errorMessage,
		handleClose,
		handleSubmit,
	} = useSupportForm(onClose);

	const fieldClassNames = {
		label: styles.fieldLabel,
		input: styles.fieldInput,
		section: styles.fieldSection,
	};

	return (
		<Modal
			opened={opened}
			onClose={handleClose}
			title={
				<Group gap={10} wrap="wrap">
					<MessageSquare size={18} className={styles.headerIcon} />
					<Text fw={600} size="lg" className={styles.headerTitle}>
						{i18n._("Contact Support Team")}
					</Text>
					<span className={styles.responseBadge}>
						<span className={styles.responseDot} aria-hidden="true" />
						{i18n._("Avg. 2h response")}
					</span>
				</Group>
			}
			classNames={{
				content: styles.modalContent,
				header: styles.modalHeader,
				body: styles.modalBody,
				close: styles.modalClose,
			}}
			overlayProps={{ backgroundOpacity: 0.55, blur: 4 }}
			centered
			size="md"
		>
			{isSubmitted ? (
				<Alert
					icon={<CheckCircle2 size={24} />}
					title={i18n._("Message Sent Successfully!")}
					color="green"
					radius="md"
					my={16}
				>
					{i18n._(
						"Thank you for contacting us. An engineer will review your inquiry and reply via email shortly.",
					)}
				</Alert>
			) : (
				<form onSubmit={handleSubmit}>
					<Stack gap={16}>
						<Text className={styles.introText}>
							{i18n._(
								"Have a question about custom VPS architecture, security benchmarks, or automated backups? Let us know below.",
							)}
						</Text>

						{errorMessage && (
							<Alert
								icon={<AlertCircle size={18} />}
								color="red"
								radius="md"
								variant="light"
							>
								{errorMessage}
							</Alert>
						)}

						<HoneypotField
							value={formData.website}
							onChange={(website) => setFormData({ ...formData, website })}
						/>

						<TextInput
							label={i18n._("Your Name")}
							placeholder={i18n._("e.g. Alex Henderson")}
							required
							classNames={fieldClassNames}
							value={formData.name}
							onChange={(e) =>
								setFormData({ ...formData, name: e.target.value })
							}
						/>

						<TextInput
							label={i18n._("Work Email")}
							placeholder="alex@company.com"
							type="email"
							leftSection={<Mail size={16} />}
							required
							classNames={fieldClassNames}
							value={formData.email}
							onChange={(e) =>
								setFormData({ ...formData, email: e.target.value })
							}
						/>

						<Select
							label={i18n._("Topic")}
							classNames={{
								...fieldClassNames,
								dropdown: styles.selectDropdown,
								option: styles.selectOption,
							}}
							data={[
								{
									value: "vps_setup",
									label: i18n._("VPS Bootstrap & SSH"),
								},
								{
									value: "cloud_sync",
									label: i18n._("Supabase Cloud Sync"),
								},
								{
									value: "ssl_cloudflare",
									label: i18n._("SSL & Cloudflare Tunnel"),
								},
								{
									value: "backups_migration",
									label: i18n._("Encrypted Backups & Migration"),
								},
								{
									value: "other",
									label: i18n._("General Question"),
								},
							]}
							value={formData.topic}
							onChange={(val) => {
								if (isSupportTopicKey(val)) {
									setFormData({ ...formData, topic: val });
								}
							}}
						/>

						<Textarea
							label={i18n._("Message")}
							placeholder={i18n._(
								"Describe what you'd like help with or what VPS provider you are using...",
							)}
							minRows={4}
							required
							classNames={fieldClassNames}
							value={formData.message}
							onChange={(e) =>
								setFormData({ ...formData, message: e.target.value })
							}
						/>

						<Group justify="flex-end" gap={10} mt={8}>
							<Button
								variant="default"
								onClick={handleClose}
								className={styles.cancelBtn}
								px={16}
								h={38}
								disabled={isSubmitting}
							>
								{i18n._("Cancel")}
							</Button>
							<Button
								type="submit"
								variant="filled"
								leftSection={<Send size={15} />}
								className={styles.submitBtn}
								px={18}
								h={38}
								loading={isSubmitting}
							>
								{i18n._("Send Message")}
							</Button>
						</Group>
					</Stack>
				</form>
			)}
		</Modal>
	);
}
