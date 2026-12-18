import { useLingui } from "@lingui/react";
import {
	Avatar,
	Badge,
	Box,
	Container,
	Grid,
	Group,
	SimpleGrid,
	Text,
	Title,
	useMantineColorScheme,
} from "@mantine/core";
import type { Author, Post } from "content-collections";
import { ArrowLeft, ArrowRight, Calendar, Clock } from "lucide-react";
import { useEffect, useRef } from "react";
import { BLOG_CATEGORY_LABELS, formatBlogDate } from "#/libs/blog";
import { LocalizedLink } from "#/libs/i18n";
import styles from "./BlogPostView.module.css";

interface BlogPostViewProps {
	post: Post;
	author?: Author;
	relatedPosts: Post[];
	prevPost?: Post | null;
	nextPost?: Post | null;
}

export function BlogPostView({
	post,
	author,
	relatedPosts,
	prevPost,
	nextPost,
}: BlogPostViewProps) {
	const { i18n } = useLingui();
	const { colorScheme } = useMantineColorScheme();
	const contentRef = useRef<HTMLDivElement>(null);

	// biome-ignore lint/correctness/useExhaustiveDependencies: Re-run DOM enhancements when post or colorScheme changes
	useEffect(() => {
		const root = contentRef.current;
		if (!root) return;

		// Add anchor IDs to h2/h3 headings for Table of Contents navigation
		const headingElements = root.querySelectorAll("h2, h3");
		let headingIdx = 0;
		for (const el of headingElements) {
			const matched = post.headings[headingIdx];
			if (matched && !el.id) {
				el.id = matched.id;
			}
			headingIdx += 1;
		}

		// Wrap tables in responsive horizontal scroll container
		const tables = root.querySelectorAll("table");
		for (const table of tables) {
			if (
				!table.parentElement?.classList.contains(styles.tableScrollContainer)
			) {
				const wrapper = document.createElement("div");
				wrapper.className = styles.tableScrollContainer;
				table.parentNode?.insertBefore(wrapper, table);
				wrapper.appendChild(table);
			}
		}

		// Render Mermaid diagrams if present
		const mermaidTargets = root.querySelectorAll<HTMLElement>(
			"pre:has(code.language-mermaid), pre.language-mermaid",
		);
		if (mermaidTargets.length > 0) {
			import("mermaid").then(({ default: mermaid }) => {
				const isDark =
					colorScheme === "dark" ||
					document.documentElement.getAttribute("data-mantine-color-scheme") ===
						"dark";
				mermaid.initialize({
					startOnLoad: false,
					theme: isDark ? "dark" : "default",
				});
				for (const target of mermaidTargets) {
					const code = target.textContent || "";
					const container = document.createElement("div");
					container.className = "mermaid";
					container.textContent = code;
					target.replaceWith(container);
				}
				mermaid.run({ querySelector: ".mermaid" });
			});
		}
	}, [post.html, post.headings, colorScheme]);

	const hasToc = post.headings.length > 0;

	return (
		<Container size={1200} className={styles.container}>
			<LocalizedLink to="/blog" className={styles.backLink}>
				<ArrowLeft size={16} />
				<span>{i18n._("Back to Blog")}</span>
			</LocalizedLink>

			<Grid gap={40}>
				<Grid.Col span={{ base: 12, md: hasToc ? 9 : 12 }}>
					<header className={styles.headerSection}>
						<Group gap="xs" wrap="wrap">
							<Badge variant="light" color="blue" radius="xl" size="sm">
								{i18n._(BLOG_CATEGORY_LABELS[post.category])}
							</Badge>
							{post.tags.map((tag) => (
								<Badge
									key={tag}
									variant="outline"
									color="gray"
									radius="xl"
									size="sm"
								>
									#{tag}
								</Badge>
							))}
						</Group>

						<Title order={1} className={styles.title}>
							{post.title}
						</Title>
						<Text className={styles.description}>{post.description}</Text>

						<div className={styles.authorRow}>
							<Group gap="sm">
								{author && <Avatar src={author.avatar} size={36} radius="xl" />}
								<div>
									<Text size="sm" fw={600} c="var(--text-primary)">
										{author?.name || "Nitrobase Team"}
									</Text>
									{author?.bio && (
										<Text size="xs" c="dimmed">
											{author.bio}
										</Text>
									)}
								</div>
							</Group>

							<Group gap="md" c="dimmed">
								<Group gap={6}>
									<Calendar size={14} />
									<Text size="xs">
										{formatBlogDate(post.publishedAt, i18n.locale)}
									</Text>
								</Group>
								<Group gap={6}>
									<Clock size={14} />
									<Text size="xs">
										{i18n._("{minutes} min read", {
											minutes: post.readingTimeMinutes,
										})}
									</Text>
								</Group>
							</Group>
						</div>
					</header>

					{post.coverImage && (
						<div className={styles.coverWrapper}>
							<img src={post.coverImage} alt={post.title} />
						</div>
					)}

					<Box
						ref={contentRef}
						className={styles.markdownBody}
						// biome-ignore lint/security/noDangerouslySetInnerHtml: Compiled markdown HTML from trusted local content-collections
						dangerouslySetInnerHTML={{ __html: post.html }}
					/>

					{(prevPost || nextPost) && (
						<div className={styles.postNavigation}>
							<SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
								{prevPost ? (
									<LocalizedLink
										to="/blog/$slug"
										params={{ slug: prevPost.slug }}
										className={styles.navCard}
									>
										<Group gap={6} mb={4}>
											<ArrowLeft size={14} color="var(--text-secondary)" />
											<Text size="xs" c="var(--text-secondary)">
												{i18n._("Previous")}
											</Text>
										</Group>
										<Text size="sm" fw={600} c="var(--text-primary)">
											{prevPost.title}
										</Text>
									</LocalizedLink>
								) : (
									<div />
								)}

								{nextPost && (
									<LocalizedLink
										to="/blog/$slug"
										params={{ slug: nextPost.slug }}
										className={`${styles.navCard} ${styles.navCardNext}`}
									>
										<Group gap={6} justify="flex-end" mb={4}>
											<Text size="xs" c="var(--text-secondary)">
												{i18n._("Next")}
											</Text>
											<ArrowRight size={14} color="var(--text-secondary)" />
										</Group>
										<Text size="sm" fw={600} c="var(--text-primary)">
											{nextPost.title}
										</Text>
									</LocalizedLink>
								)}
							</SimpleGrid>
						</div>
					)}
				</Grid.Col>

				{hasToc && (
					<Grid.Col span={{ base: 12, md: 3 }} visibleFrom="md">
						<aside className={styles.tocCard}>
							<div className={styles.tocTitle}>{i18n._("On this page")}</div>
							<nav className={styles.tocList}>
								{post.headings.map((heading) => (
									<a
										key={heading.id}
										href={`#${heading.id}`}
										className={`${styles.tocLink} ${
											heading.level === 3 ? styles.tocLinkNested : ""
										}`}
									>
										{heading.text}
									</a>
								))}
							</nav>
						</aside>
					</Grid.Col>
				)}
			</Grid>

			{relatedPosts.length > 0 && (
				<section className={styles.relatedSection}>
					<Title order={3} mb="lg" size="h4">
						{i18n._("More from Nitrobase Blog")}
					</Title>
					<SimpleGrid cols={{ base: 1, sm: 2, md: 3 }} spacing="md">
						{relatedPosts.map((related) => (
							<LocalizedLink
								key={related.slug}
								to="/blog/$slug"
								params={{ slug: related.slug }}
								className={styles.relatedCard}
							>
								<div>
									<Badge
										variant="light"
										color="gray"
										size="xs"
										radius="xl"
										mb={8}
									>
										{i18n._(BLOG_CATEGORY_LABELS[related.category])}
									</Badge>
									<Text fw={600} size="sm" mb={6} c="var(--text-primary)">
										{related.title}
									</Text>
								</div>
								<Text size="xs" c="dimmed">
									{formatBlogDate(related.publishedAt, i18n.locale)}
								</Text>
							</LocalizedLink>
						))}
					</SimpleGrid>
				</section>
			)}
		</Container>
	);
}
