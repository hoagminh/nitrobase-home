import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import { useLingui } from "@lingui/react";
import {
	Box,
	Group,
	Stack,
	Text,
	Title,
	useMantineColorScheme,
} from "@mantine/core";
import { useLocation } from "@tanstack/react-router";
import { ShieldCheck } from "lucide-react";
import { GitHubIcon } from "#/components/shared/GitHubIcon";
import { FOOTER_SECTIONS } from "#/constants/landing";
import { NewsletterForm } from "#/features/newsletter/NewsletterForm";
import { LocalizedLink } from "#/libs/i18n";
import { isHomePath } from "#/libs/navigation";
import type { IFooterLink } from "#/types/landing";
import styles from "./Footer.module.css";

interface ISocialLink {
	id: string;
	label: MessageDescriptor;
	href: string;
	icon: React.FC<{ size?: number }>;
}

function DiscordIcon({ size = 16 }: { size?: number }) {
	return (
		<svg
			width={size}
			height={size}
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="2"
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden="true"
		>
			<path d="M18 6h0a14.5 14.5 0 0 0-4-1.5 9.6 9.6 0 0 0-.4 1.5 13.8 13.8 0 0 0-3.2 0 9.6 9.6 0 0 0-.4-1.5 14.5 14.5 0 0 0-4 1.5C3.5 11 3.5 16 5 18a14.5 14.5 0 0 0 4.5 2.5 11 11 0 0 0 1-1.5 9 9 0 0 1-2.5-1.2c.2-.2.4-.3.6-.5a10 10 0 0 0 8 0c.2.2.4.3.6.5a9 9 0 0 1-2.5 1.2 11 11 0 0 0 1 1.5 14.5 14.5 0 0 0 4.5-2.5c1.5-2 1.5-7-1-12z" />
			<circle cx="8.5" cy="12" r="1.5" />
			<circle cx="15.5" cy="12" r="1.5" />
		</svg>
	);
}

const SOCIAL_LINKS: readonly ISocialLink[] = [
	{
		id: "github",
		label: msg({ id: "GitHub" }),
		href: "https://github.com/AydenGroup/nitrobase",
		icon: GitHubIcon,
	},
	{
		id: "discord",
		label: msg({ id: "Discord" }),
		href: "https://discord.gg/C6vPwEpNV7",
		icon: DiscordIcon,
	},
];

function renderFooterLink(
	link: IFooterLink,
	isHomePage: boolean,
	label: string,
) {
	if (link.href.startsWith("/")) {
		return (
			<LocalizedLink key={link.id} to={link.href} className={styles.link}>
				{label}
			</LocalizedLink>
		);
	}

	if (link.href.startsWith("#") && link.href.length > 1 && !isHomePage) {
		return (
			<LocalizedLink
				key={link.id}
				to="/"
				hash={link.href.slice(1)}
				className={styles.link}
			>
				{label}
			</LocalizedLink>
		);
	}

	return (
		<a key={link.id} href={link.href} className={styles.link}>
			{label}
		</a>
	);
}

/**
 * Global site footer with brand summary, social links, navigation columns, and newsletter signup.
 */
export function Footer() {
	const { i18n } = useLingui();
	const location = useLocation();
	const { colorScheme } = useMantineColorScheme();

	const isDark = colorScheme === "dark";
	const isHomePage = isHomePath(location.pathname);

	return (
		<Box component="footer" className={styles.footer}>
			<div className={styles.mainRow}>
				<Stack gap={16}>
					<img
						src={
							isDark
								? "/assets/landing/logo-dark.svg"
								: "/assets/landing/logo-light.svg"
						}
						alt="Nitrobase"
						className={styles.logoImg}
					/>
					<Title order={3} className={styles.brandHeadline}>
						{i18n._("Self-host Supabase & BaaS, without the complexity.")}
					</Title>
					<Text className={styles.brandDesc} maw={350}>
						{i18n._(
							"Nitrobase is a fair-source self-hosted PaaS & BaaS control panel. Connect any VPS, deploy Supabase, Appwrite, PocketBase, databases, or Git apps in minutes, and own your infrastructure 100%.",
						)}
					</Text>
					<Group gap={12} className={styles.socialRow}>
						{SOCIAL_LINKS.map((item) => {
							const Icon = item.icon;
							return (
								<a
									key={item.id}
									href={item.href}
									target="_blank"
									rel="noopener noreferrer"
									className={styles.socialBox}
									aria-label={i18n._(item.label)}
								>
									<span className={styles.srOnly}>{i18n._(item.label)}</span>
									<Icon size={16} />
								</a>
							);
						})}
					</Group>
				</Stack>

				{FOOTER_SECTIONS.map((section) => (
					<div key={section.id} className={styles.linksCol}>
						<h4 className={styles.colTitle}>{i18n._(section.title)}</h4>
						<div className={styles.linksList}>
							{section.links.map((link) =>
								renderFooterLink(link, isHomePage, i18n._(link.label)),
							)}
						</div>
					</div>
				))}

				<NewsletterForm styles={styles} />
			</div>

			<Group
				justify="space-between"
				align="center"
				className={styles.bottomRow}
			>
				<Text component="span" className={styles.copyright}>
					{i18n._("© {year} Nitrobase. All rights reserved.", {
						year: new Date().getUTCFullYear(),
					})}
				</Text>
				<Group gap={8} align="center">
					<ShieldCheck size={16} />
					<Text component="span" className={styles.secureBadge}>
						{i18n._("Secure infrastructure. Your data. Your control.")}
					</Text>
				</Group>
			</Group>
		</Box>
	);
}
