const HOME_PATH_REGEX = /^\/(?:[a-z]{2}\/?)?$/;

/**
 * Returns true when `pathname` corresponds to the localized or root landing page (`/` or `/<locale>`).
 */
export function isHomePath(pathname: string): boolean {
	return HOME_PATH_REGEX.test(pathname);
}
