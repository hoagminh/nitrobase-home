import type { MessageDescriptor } from "@lingui/core";

/**
 * Navigation link descriptor shared by Navbar and Footer.
 */
export interface INavLink {
	id: string;
	label: MessageDescriptor;
	href: string;
}

/**
 * Footer link descriptor (alias of `INavLink`).
 */
export type IFooterLink = INavLink;

/**
 * Grouped column of links in the global footer.
 */
export interface IFooterSection {
	id: string;
	title: MessageDescriptor;
	links: IFooterLink[];
}
