import type { Post } from "content-collections";
import { useMemo, useState } from "react";
import type { BlogCategoryFilter } from "#/libs/blog";
import { filterAndPaginatePosts } from "./filterPosts";

/**
 * Manages category filter, search query, and pagination state for the Blog listing view.
 */
export function useBlogList(posts: readonly Post[]) {
	const [selectedCategory, setSelectedCategory] =
		useState<BlogCategoryFilter>("all");
	const [searchQuery, setSearchQuery] = useState("");
	const [currentPage, setCurrentPage] = useState(1);

	const pagination = useMemo(
		() =>
			filterAndPaginatePosts(posts, selectedCategory, searchQuery, currentPage),
		[posts, selectedCategory, searchQuery, currentPage],
	);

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

	return {
		selectedCategory,
		searchQuery,
		...pagination,
		handleCategoryChange,
		handleSearchChange,
		handlePageChange,
	};
}
