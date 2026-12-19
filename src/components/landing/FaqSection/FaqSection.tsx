import { useLingui } from "@lingui/react";
import {
	Accordion,
	Box,
	Button,
	Group,
	Stack,
	Text,
	ThemeIcon,
	Title,
} from "@mantine/core";
import { useDisclosure } from "@mantine/hooks";
import { ChevronDown, CircleHelp, MoveRight, ShieldCheck } from "lucide-react";
import { ContactSupportModal } from "#/features/support/ContactSupportModal";
import { useLandingContent } from "#/libs/landing";
import styles from "./FaqSection.module.css";

/**
 * Landing page FAQ accordion section with a trigger for the Contact Support modal.
 */
export function FaqSection() {
	const { i18n } = useLingui();
	const { faqItems } = useLandingContent();
	const [contactOpened, { open: openContact, close: closeContact }] =
		useDisclosure(false);

	return (
		<Box component="section" id="faq" className={styles.section}>
			<Group justify="space-between" align="flex-start" className={styles.grid}>
				<Stack gap={48} className={styles.leftColumn}>
					<Stack gap={16} align="flex-start">
						<div className={styles.badgeTag}>
							<CircleHelp size={13} className={styles.badgeIcon} />
							<span>{i18n._("FAQ")}</span>
						</div>
						<Title order={2} className={styles.title}>
							{i18n._("Everything you need to know")}
							<br />
							<span className={styles.highlightText}>
								{i18n._("about self-hosting with Nitrobase.")}
							</span>
						</Title>
						<Text className={styles.description}>
							{i18n._(
								"Clear, technical answers to common questions about VPS requirements, Cloud Sync, encrypted backups, MCP agents, and security architecture.",
							)}
						</Text>
					</Stack>

					<Group
						gap={16}
						align="flex-start"
						className={styles.supportCard}
						wrap="nowrap"
					>
						<ThemeIcon
							size={44}
							radius="md"
							variant="light"
							className={styles.supportIcon}
						>
							<ShieldCheck size={20} />
						</ThemeIcon>
						<Stack gap={6} align="flex-start">
							<Title order={4} className={styles.supportTitle}>
								{i18n._("Still have questions?")}
							</Title>
							<Text className={styles.supportDesc}>
								{i18n._("Our team is here to help. Reach out anytime.")}
							</Text>
							<Button
								variant="subtle"
								size="xs"
								px={0}
								rightSection={<MoveRight size={14} />}
								className={styles.contactBtn}
								onClick={openContact}
								justify="flex-start"
							>
								{i18n._("Contact Support")}
							</Button>
						</Stack>
					</Group>
				</Stack>

				<Box className={styles.rightColumn}>
					<Accordion
						defaultValue="faq-1"
						chevron={<ChevronDown size={20} />}
						classNames={{
							root: styles.accordionRoot,
							item: styles.accordionItem,
							control: styles.accordionControl,
							label: styles.accordionLabel,
							chevron: styles.accordionChevron,
							panel: styles.accordionPanel,
							content: styles.accordionContent,
						}}
					>
						{faqItems.map((item) => (
							<Accordion.Item key={item.id} value={item.id}>
								<Accordion.Control>{item.question}</Accordion.Control>
								<Accordion.Panel>{item.answer}</Accordion.Panel>
							</Accordion.Item>
						))}
					</Accordion>
				</Box>
			</Group>

			<ContactSupportModal opened={contactOpened} onClose={closeContact} />
		</Box>
	);
}
