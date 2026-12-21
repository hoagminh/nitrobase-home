import type { BlogCategoryFilter, BlogPostSummary } from "#/libs/blog";

/** Default number of blog posts rendered per page. */
export const BLOG_POSTS_PER_PAGE = 10;

/**
 * Paginated and filtered blog listing output.
 */
export type PaginatedBlogPosts = {
	readonly filteredPosts: BlogPostSummary[];
	readonly totalPages: number;
	readonly safePage: number;
	readonly pageStartIndex: number;
	readonly postsPerPage: number;
	readonly paginatedPosts: BlogPostSummary[];
	readonly featuredPost: BlogPostSummary | undefined;
	readonly gridPosts: BlogPostSummary[];
};

function matchesSearchQuery(post: BlogPostSummary, query: string): boolean {
	if (!query) return true;
	return (
		post.title.toLowerCase().includes(query) ||
		post.description.toLowerCase().includes(query) ||
		post.tags.some((tag) => tag.toLowerCase().includes(query))
	);
}

/**
 * Pure function that filters blog posts by category and search text,
 * computes pagination bounds, and separates the featured post on page 1.
 */
export function filterAndPaginatePosts(
	posts: readonly BlogPostSummary[],
	category: BlogCategoryFilter,
	searchQuery: string,
	currentPage: number,
	postsPerPage = BLOG_POSTS_PER_PAGE,
): PaginatedBlogPosts {
	const normalizedQuery = searchQuery.trim().toLowerCase();
	const filteredPosts = posts.filter((post) => {
		const matchesCategory = category === "all" || post.category === category;
		return matchesCategory && matchesSearchQuery(post, normalizedQuery);
	});

	const totalPages = Math.max(
		1,
		Math.ceil(filteredPosts.length / postsPerPage),
	);
	const safePage = Math.max(1, Math.min(currentPage, totalPages));
	const startIndex = (safePage - 1) * postsPerPage;
	const paginatedPosts = filteredPosts.slice(
		startIndex,
		startIndex + postsPerPage,
	);

	const showFeatured =
		safePage === 1 && category === "all" && normalizedQuery.length === 0;
	const featuredPost = showFeatured
		? paginatedPosts.find((p) => p.featured) || paginatedPosts[0]
		: undefined;
	const gridPosts = featuredPost
		? paginatedPosts.filter((p) => p.slug !== featuredPost.slug)
		: paginatedPosts;

	return {
		filteredPosts,
		totalPages,
		safePage,
		pageStartIndex: startIndex,
		postsPerPage,
		paginatedPosts,
		featuredPost,
		gridPosts,
	};
}
