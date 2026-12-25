import { defaultLocale, type Locale } from "#/libs/i18n";

const HOME_PATH_REGEX = /^\/(?:[a-z]{2}\/?)?$/;

const LOCALIZABLE_HREF_REGEX =
	/(<a\b[^>]*\bhref=)(["'])(\/(?:(?:docs|blog|policy|terms-of-service)(?:[/?#][^"']*)?|[?#][^"']*)?)\2/gi;

/**
 * Returns true when `pathname` corresponds to the localized or root landing page (`/` or `/<locale>`).
 */
export function isHomePath(pathname: string): boolean {
	return HOME_PATH_REGEX.test(pathname);
}

/**
 * Rewrites internal route `href` attributes inside compiled Markdown HTML
 * (e.g. `/docs/...`, `/blog/...`, `/policy`, `/terms-of-service`, `/`)
 * to include the active non-default locale prefix so clicking links in
 * rendered articles preserves the selected language.
 */
export function localizeHtmlLinks(html: string, locale: Locale): string {
	if (locale === defaultLocale || !html) {
		return html;
	}
	return html.replace(
		LOCALIZABLE_HREF_REGEX,
		(_match, prefix: string, quote: string, path: string) => {
			const localized = path === "/" ? `/${locale}` : `/${locale}${path}`;
			return `${prefix}${quote}${localized}${quote}`;
		},
	);
}
