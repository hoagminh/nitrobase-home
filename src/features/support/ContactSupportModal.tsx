import { useLingui } from "@lingui/react";
import {
	Alert,
	Badge,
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

	return (
		<Modal
			opened={opened}
			onClose={handleClose}
			title={
				<Group gap={10}>
					<MessageSquare size={20} />
					<Text fw={700} size="lg">
						{i18n._("Contact Support Team")}
					</Text>
					<Badge variant="light" color="green" size="sm">
						{i18n._("Avg. 2h response")}
					</Badge>
				</Group>
			}
			radius="lg"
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
						<Text size="sm" c="dimmed">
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
							value={formData.email}
							onChange={(e) =>
								setFormData({ ...formData, email: e.target.value })
							}
						/>

						<Select
							label={i18n._("Topic")}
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
							value={formData.message}
							onChange={(e) =>
								setFormData({ ...formData, message: e.target.value })
							}
						/>

						<Group justify="flex-end" mt={8}>
							<Button
								variant="default"
								onClick={handleClose}
								radius="md"
								disabled={isSubmitting}
							>
								{i18n._("Cancel")}
							</Button>
							<Button
								type="submit"
								leftSection={<Send size={16} />}
								radius="md"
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
