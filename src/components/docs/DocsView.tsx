import { useLingui } from "@lingui/react";
import {
	Box,
	Container,
	Grid,
	Group,
	NavLink,
	Paper,
	SimpleGrid,
	Stack,
	Text,
	Title,
	useMantineColorScheme,
} from "@mantine/core";
import type { Doc } from "content-collections";
import {
	Activity,
	ArrowLeft,
	ArrowRight,
	ArrowUpRight,
	BookOpen,
	Boxes,
	Code2,
	Compass,
	GitPullRequest,
	HardDrive,
	LayoutGrid,
	Rocket,
	Server,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { DiscordIcon } from "#/components/shared/DiscordIcon";
import {
	DOC_SECTIONS,
	type DocSectionId,
	getDocNavigationContext,
} from "#/constants/docs-navigation";
import { useMarkdownEnhancements } from "#/features/markdown/useMarkdownEnhancements";
import { LocalizedLink, resolveLocale } from "#/libs/i18n";
import { localizeHtmlLinks } from "#/libs/navigation";
import { SITE_IDENTITY } from "#/libs/seo";
import styles from "./DocsView.module.css";

const SECTION_ICONS = {
	"getting-started": Rocket,
	"core-concepts": Boxes,
	"server-networking": Server,
	"apps-templates": LayoutGrid,
	guides: Compass,
	"backup-recovery": HardDrive,
	maintenance: Activity,
	"api-reference": Code2,
	contributing: GitPullRequest,
} satisfies Record<
	DocSectionId,
	React.ComponentType<{
		size?: number;
		className?: string;
		strokeWidth?: number;
	}>
>;

interface DocsViewProps {
	doc: Doc;
	currentSlug: string;
}

/**
 * Technical documentation viewer with collapsible sidebar navigation, Markdown enhancements, and pagination.
 */
export function DocsView({ doc, currentSlug }: DocsViewProps) {
	const { i18n } = useLingui();
	const { colorScheme } = useMantineColorScheme();
	const contentRef = useRef<HTMLDivElement>(null);
	const activeLocale = resolveLocale(i18n.locale);
	const localizedHtml = useMemo(
		() => localizeHtmlLinks(doc.html, activeLocale),
		[doc.html, activeLocale],
	);

	useMarkdownEnhancements({
		rootRef: contentRef,
		html: localizedHtml,
		isDark: colorScheme === "dark",
		tableScrollClass: styles.tableScrollContainer,
		mermaidContainerClass: styles.mermaidContainer,
		codeBlocks: {
			asciiDiagramClass: styles.asciiDiagramBlock,
			diagramLabel: i18n._("DIAGRAM"),
			copyLabel: i18n._("Copy"),
			copiedLabel: i18n._("Copied!"),
			copyAriaLabel: i18n._("Copy code"),
		},
	});

	// Navigation accordion state
	const [openedSections, setOpenedSections] = useState<Record<string, boolean>>(
		() => {
			const initial: Record<string, boolean> = {};
			for (const section of DOC_SECTIONS) {
				const isCurrent = section.items.some(
					(item) => item.slug === currentSlug,
				);
				if (isCurrent) {
					initial[section.id] = true;
				}
			}
			if (Object.keys(initial).length === 0 && DOC_SECTIONS.length > 0) {
				initial[DOC_SECTIONS[0].id] = true;
			}
			return initial;
		},
	);

	// Auto-expand the active section whenever the current page changes
	useEffect(() => {
		const activeSection = DOC_SECTIONS.find((s) =>
			s.items.some((item) => item.slug === currentSlug),
		);
		if (activeSection) {
			setOpenedSections((prev) => ({
				...prev,
				[activeSection.id]: true,
			}));
		}
	}, [currentSlug]);

	const { currentSection, prevItem, nextItem } =
		getDocNavigationContext(currentSlug);

	return (
		<Container size={1320} className={styles.container}>
			<Grid gap={40} className={styles.layoutGrid}>
				{/* Sidebar (Navigation) */}
				<Grid.Col span={{ base: 12, md: 3.5, lg: 3 }}>
					<div className={styles.sidebarWrapper}>
						<div className={styles.sidebarHeader}>
							<Text
								size="xs"
								fw={700}
								tt="uppercase"
								className={styles.sidebarSectionTitle}
							>
								{i18n._("Documentation")}
							</Text>
						</div>
						<Stack gap={4}>
							{DOC_SECTIONS.map((section) => {
								const SectionIcon = SECTION_ICONS[section.id] || BookOpen;
								const isOpened = openedSections[section.id] ?? false;
								const hasActiveChild = section.items.some(
									(item) => item.slug === currentSlug,
								);

								return (
									<NavLink
										key={section.id}
										component="button"
										type="button"
										label={i18n._(section.title)}
										leftSection={
											<SectionIcon
												size={16}
												strokeWidth={1.8}
												className={`${styles.sectionNavIcon} ${hasActiveChild ? styles.sectionNavIconActive : ""}`}
											/>
										}
										opened={isOpened}
										onChange={(opened) =>
											setOpenedSections((prev) => ({
												...prev,
												[section.id]: opened,
											}))
										}
										childrenOffset={0}
										className={`${styles.sectionNavLink} ${hasActiveChild ? styles.sectionNavLinkHasActive : ""}`}
										classNames={{
											root: styles.sectionNavLinkRoot,
											label: styles.sectionNavLinkLabel,
											chevron: styles.sectionNavLinkChevron,
											children: styles.sectionNavChildren,
										}}
									>
										{section.items.map((item) => {
											const isActive = currentSlug === item.slug;
											return (
												<NavLink
													key={item.slug}
													component={LocalizedLink}
													to={`/docs/${item.slug}`}
													label={i18n._(item.title)}
													active={isActive}
													className={`${styles.childNavLink} ${isActive ? styles.childNavLinkActive : ""}`}
													classNames={{
														root: styles.childNavLinkRoot,
														label: styles.childNavLinkLabel,
													}}
												/>
											);
										})}
									</NavLink>
								);
							})}
						</Stack>
					</div>
				</Grid.Col>

				{/* Main Content Area */}
				<Grid.Col span={{ base: 12, md: 8.5, lg: 9 }}>
					<Paper className={styles.contentPaper}>
						<header className={styles.headerSection}>
							{currentSection && (
								<div className={styles.badgeTag}>
									<BookOpen size={13} className={styles.badgeIcon} />
									{i18n._(currentSection.title)}
								</div>
							)}

							<Title order={1} className={styles.title}>
								{doc.title}
							</Title>

							{doc.description && (
								<Text size="md" className={styles.description}>
									{doc.description}
								</Text>
							)}
						</header>

						<Box
							ref={contentRef}
							className={styles.markdownBody}
							// biome-ignore lint/security/noDangerouslySetInnerHtml: Trusted HTML compiled from internal markdown collection
							dangerouslySetInnerHTML={{ __html: localizedHtml }}
						/>

						{/* Community Help CTA */}
						<aside className={styles.communityHelpCard}>
							<div className={styles.communityHelpText}>
								<Text size="sm" fw={600} c="var(--text-primary)">
									{i18n._("Need help or have a question?")}
								</Text>
								<Text size="xs" c="var(--text-secondary)">
									{i18n._(
										"Join our Discord community to troubleshoot with the team and other self-hosters.",
									)}
								</Text>
							</div>
							<a
								href={SITE_IDENTITY.discordUrl}
								target="_blank"
								rel="noopener noreferrer"
								className={styles.communityHelpBtn}
							>
								<DiscordIcon size={15} />
								<span>{i18n._("Join Discord")}</span>
								<ArrowUpRight size={14} aria-hidden="true" />
							</a>
						</aside>

						{/* Pagination (Prev & Next) */}
						<div className={styles.paginationGrid}>
							<SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
								{prevItem ? (
									<LocalizedLink
										to={`/docs/${prevItem.slug}`}
										className={styles.pageCard}
									>
										<Group gap={6} mb={4}>
											<ArrowLeft size={14} color="var(--text-secondary)" />
											<Text size="xs" c="var(--text-secondary)">
												{i18n._("Previous")}
											</Text>
										</Group>
										<Text size="sm" fw={600} c="var(--text-primary)">
											{i18n._(prevItem.title)}
										</Text>
									</LocalizedLink>
								) : (
									<div />
								)}

								{nextItem && (
									<LocalizedLink
										to={`/docs/${nextItem.slug}`}
										className={styles.pageCard}
										style={{ textAlign: "right" }}
									>
										<Group gap={6} justify="flex-end" mb={4}>
											<Text size="xs" c="var(--text-secondary)">
												{i18n._("Next")}
											</Text>
											<ArrowRight size={14} color="var(--text-secondary)" />
										</Group>
										<Text size="sm" fw={600} c="var(--text-primary)">
											{i18n._(nextItem.title)}
										</Text>
									</LocalizedLink>
								)}
							</SimpleGrid>
						</div>
					</Paper>
				</Grid.Col>
			</Grid>
		</Container>
	);
}
