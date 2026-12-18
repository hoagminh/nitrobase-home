import { useLingui } from "@lingui/react";
import {
	Avatar,
	Badge,
	Box,
	Container,
	Group,
	Pagination,
	SimpleGrid,
	Text,
	TextInput,
	Title,
} from "@mantine/core";
import type { Post } from "content-collections";
import { ArrowRight, BookOpen, Clock, Newspaper, Search } from "lucide-react";
import { useMemo, useState } from "react";
import {
	BLOG_CATEGORIES,
	BLOG_CATEGORY_LABELS,
	type BlogCategoryFilter,
	formatBlogDate,
	resolveAuthor,
} from "#/libs/blog";
import { LocalizedLink } from "#/libs/i18n";
import styles from "./BlogListView.module.css";

const POSTS_PER_PAGE = 10;

interface BlogListViewProps {
	posts: Post[];
}

export function BlogListView({ posts }: BlogListViewProps) {
	const { i18n } = useLingui();
	const [selectedCategory, setSelectedCategory] =
		useState<BlogCategoryFilter>("all");
	const [searchQuery, setSearchQuery] = useState("");
	const [currentPage, setCurrentPage] = useState(1);

	const filteredPosts = useMemo(() => {
		const q = searchQuery.trim().toLowerCase();
		return posts.filter((post) => {
			const matchesCategory =
				selectedCategory === "all" || post.category === selectedCategory;
			if (!matchesCategory) return false;
			if (!q) return true;
			return (
				post.title.toLowerCase().includes(q) ||
				post.description.toLowerCase().includes(q) ||
				post.tags.some((tag) => tag.toLowerCase().includes(q))
			);
		});
	}, [posts, selectedCategory, searchQuery]);

	const totalPages = Math.max(
		1,
		Math.ceil(filteredPosts.length / POSTS_PER_PAGE),
	);
	const safePage = Math.min(currentPage, totalPages);
	const pageStartIndex = (safePage - 1) * POSTS_PER_PAGE;
	const paginatedPosts = filteredPosts.slice(
		pageStartIndex,
		pageStartIndex + POSTS_PER_PAGE,
	);

	const showFeatured =
		safePage === 1 && selectedCategory === "all" && !searchQuery.trim();
	const featuredPost = showFeatured
		? paginatedPosts.find((p) => p.featured) || paginatedPosts[0]
		: undefined;
	const gridPosts = featuredPost
		? paginatedPosts.filter((p) => p.slug !== featuredPost.slug)
		: paginatedPosts;

	const handleCategoryChange = (category: BlogCategoryFilter) => {
		setSelectedCategory(category);
		setCurrentPage(1);
	};

	const handleSearchChange = (value: string) => {
		setSearchQuery(value);
		setCurrentPage(1);
	};

	const handlePageChange = (page: number) => {
		setCurrentPage(page);
		if (typeof window !== "undefined") {
			window.scrollTo({ top: 0, behavior: "smooth" });
		}
	};

	return (
		<Container size={1200} className={styles.container}>
			<header className={styles.headerSection}>
				<div className={styles.badgeTag}>
					<Newspaper size={14} className={styles.badgeIcon} />
					<span>{i18n._("Engineering & Releases")}</span>
				</div>

				<Title order={1} className={styles.title}>
					{i18n._("Nitrobase Blog")}
				</Title>
				<Text className={styles.subtitle}>
					{i18n._(
						"Release notes, architecture deep dives, and practical self-hosting guides for running PostgreSQL and Supabase on your own VPS.",
					)}
				</Text>
			</header>

			<div className={styles.controlsRow}>
				<div className={styles.categoryTabs}>
					{BLOG_CATEGORIES.map((cat) => {
						const isActive = selectedCategory === cat;
						return (
							<button
								key={cat}
								type="button"
								className={`${styles.categoryTab} ${
									isActive ? styles.categoryTabActive : ""
								}`}
								onClick={() => handleCategoryChange(cat)}
							>
								{i18n._(BLOG_CATEGORY_LABELS[cat])}
							</button>
						);
					})}
				</div>

				<TextInput
					value={searchQuery}
					onChange={(e) => handleSearchChange(e.currentTarget.value)}
					placeholder={i18n._("Search articles...")}
					aria-label={i18n._("Search articles")}
					leftSection={<Search size={15} />}
					radius="xl"
					size="sm"
					className={styles.searchInput}
					classNames={{
						input: styles.searchInputField,
						section: styles.searchInputSection,
					}}
				/>
			</div>

			{filteredPosts.length === 0 ? (
				<Box className={styles.emptyState}>
					<Text fw={600} size="md" mb={6}>
						{i18n._("No articles found")}
					</Text>
					<Text size="sm" c="dimmed">
						{i18n._("Try adjusting your category filter or search query.")}
					</Text>
				</Box>
			) : (
				<>
					{featuredPost && (
						<FeaturedPostCard post={featuredPost} locale={i18n.locale} />
					)}

					{gridPosts.length > 0 && (
						<SimpleGrid cols={{ base: 1, sm: 2, md: 3 }} spacing="lg">
							{gridPosts.map((post) => (
								<PostCard key={post.slug} post={post} locale={i18n.locale} />
							))}
						</SimpleGrid>
					)}

					{totalPages > 1 && (
						<div className={styles.paginationWrapper}>
							<Text size="xs" c="dimmed">
								{i18n._("Showing {from}–{to} of {total} articles", {
									from: pageStartIndex + 1,
									to: Math.min(
										pageStartIndex + POSTS_PER_PAGE,
										filteredPosts.length,
									),
									total: filteredPosts.length,
								})}
							</Text>
							<Pagination
								total={totalPages}
								value={safePage}
								onChange={handlePageChange}
								radius="md"
								size="sm"
								withEdges
								classNames={{
									control: styles.paginationControl,
									dots: styles.paginationDots,
								}}
							/>
						</div>
					)}
				</>
			)}
		</Container>
	);
}

function FeaturedPostCard({ post, locale }: { post: Post; locale: string }) {
	const { i18n } = useLingui();
	const author = resolveAuthor(post.author);

	return (
		<LocalizedLink
			to="/blog/$slug"
			params={{ slug: post.slug }}
			className={styles.featuredCard}
		>
			<div className={styles.featuredCover}>
				{post.coverImage ? (
					<img src={post.coverImage} alt={post.title} />
				) : (
					<div className={styles.coverFallback}>
						<BookOpen size={36} strokeWidth={1.5} />
						<Text size="xs" fw={600} tt="uppercase">
							{i18n._(BLOG_CATEGORY_LABELS[post.category])}
						</Text>
					</div>
				)}
			</div>

			<div className={styles.featuredBody}>
				<div>
					<Group gap="xs">
						<Badge variant="light" color="blue" radius="xl" size="sm">
							{i18n._("Featured")}
						</Badge>
						<Badge variant="outline" color="gray" radius="xl" size="sm">
							{i18n._(BLOG_CATEGORY_LABELS[post.category])}
						</Badge>
					</Group>

					<Title order={2} className={styles.featuredTitle}>
						{post.title}
					</Title>
					<Text className={styles.featuredExcerpt}>{post.description}</Text>
				</div>

				<div className={styles.metaFooter}>
					<Group gap="xs">
						{author && (
							<>
								<Avatar src={author.avatar} size={24} radius="xl" />
								<Text size="xs" fw={500} c="var(--text-primary)">
									{author.name}
								</Text>
								<span>·</span>
							</>
						)}
						<span>{formatBlogDate(post.publishedAt, locale)}</span>
						<span>·</span>
						<Group gap={4}>
							<Clock size={12} />
							<span>
								{i18n._("{minutes} min read", {
									minutes: post.readingTimeMinutes,
								})}
							</span>
						</Group>
					</Group>

					<Group gap={4} c="var(--action-primary)">
						<Text size="xs" fw={600}>
							{i18n._("Read more")}
						</Text>
						<ArrowRight size={14} />
					</Group>
				</div>
			</div>
		</LocalizedLink>
	);
}

function PostCard({ post, locale }: { post: Post; locale: string }) {
	const { i18n } = useLingui();
	const author = resolveAuthor(post.author);

	return (
		<LocalizedLink
			to="/blog/$slug"
			params={{ slug: post.slug }}
			className={styles.postCard}
		>
			<div className={styles.cardCover}>
				{post.coverImage ? (
					<img src={post.coverImage} alt={post.title} />
				) : (
					<div className={styles.coverFallback}>
						<BookOpen size={28} strokeWidth={1.5} />
					</div>
				)}
			</div>

			<div className={styles.cardContent}>
				<div>
					<Group justify="space-between" align="center">
						<Badge variant="light" color="gray" radius="xl" size="xs">
							{i18n._(BLOG_CATEGORY_LABELS[post.category])}
						</Badge>
						<Group gap={4} c="dimmed">
							<Clock size={12} />
							<Text size="xs">
								{i18n._("{minutes} min read", {
									minutes: post.readingTimeMinutes,
								})}
							</Text>
						</Group>
					</Group>

					<Title order={3} className={styles.cardTitle}>
						{post.title}
					</Title>
					<Text className={styles.cardExcerpt}>{post.description}</Text>
				</div>

				<div className={styles.metaFooter}>
					<Group gap={6}>
						{author && <Avatar src={author.avatar} size={20} radius="xl" />}
						<span>{author?.name || "Nitrobase"}</span>
					</Group>
					<span>{formatBlogDate(post.publishedAt, locale)}</span>
				</div>
			</div>
		</LocalizedLink>
	);
}
