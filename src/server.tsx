import handler, { createServerEntry } from "@tanstack/react-start/server-entry";
import {
	createCookieHeader,
	i18nServerEntry,
	resolveLocale,
} from "./libs/i18n";

export default createServerEntry({
	async fetch(request) {
		const { redirect, setCookie } = i18nServerEntry(request);
		if (redirect) {
			return redirect;
		}

		const response = await handler.fetch(request);

		if (setCookie) {
			const cookieValue = createCookieHeader(resolveLocale(setCookie.value));
			response.headers.append("Set-Cookie", cookieValue);
		}

		return response;
	},
});
