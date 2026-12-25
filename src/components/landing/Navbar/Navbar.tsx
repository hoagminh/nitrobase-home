import { useLingui } from "@lingui/react";
import {
	ActionIcon,
	Burger,
	Drawer,
	Group,
	Menu,
	SegmentedControl,
	Select,
	Stack,
	Text,
	useMantineColorScheme,
} from "@mantine/core";
import { useLocation } from "@tanstack/react-router";
import { Check, Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";
import { DiscordIcon } from "#/components/shared/DiscordIcon";
import { GitHubIcon } from "#/components/shared/GitHubIcon";
import { LocaleFlag } from "#/components/shared/LocaleFlag";
import { NAV_LINKS } from "#/constants/landing";
import {
	isValidLocale,
	LocalizedLink,
	locales,
	resolveLocale,
	useLocale,
} from "#/libs/i18n";
import { isHomePath } from "#/libs/navigation";
import { SITE_IDENTITY } from "#/libs/seo";
import type { INavLink } from "#/types/landing";
import styles from "./Navbar.module.css";

/**
 * Global sticky navigation header with localized links, language/theme controls, and mobile drawer.
 */
export function Navbar() {
	const { i18n } = useLingui();
	const location = useLocation();
	const { colorScheme, toggleColorScheme, setColorScheme } =
		useMantineColorScheme();
	const { currentLocale, switchLocale } = useLocale();
	const [opened, setOpened] = useState(false);
	const [scrolled, setScrolled] = useState(false);

	const isDark = colorScheme === "dark";
	const isHomePage = isHomePath(location.pathname);
	const activeLocale = resolveLocale(currentLocale);

	useEffect(() => {
		const handleScroll = () => {
			setScrolled(window.scrollY > 10);
		};
		window.addEventListener("scroll", handleScroll, { passive: true });
		return () => window.removeEventListener("scroll", handleScroll);
	}, []);

	const renderNavLink = (
		link: INavLink,
		className: string,
		onClick?: () => void,
	) => {
		if (link.href.startsWith("/")) {
			return (
				<LocalizedLink
					key={link.id}
					to={link.href}
					className={className}
					onClick={onClick}
				>
					{i18n._(link.label)}
				</LocalizedLink>
			);
		}

		if (link.href.startsWith("#")) {
			if (isHomePage) {
				return (
					<a
						key={link.id}
						href={link.href}
						className={className}
						onClick={onClick}
					>
						{i18n._(link.label)}
					</a>
				);
			}

			return (
				<LocalizedLink
					key={link.id}
					to="/"
					hash={link.href.slice(1)}
					className={className}
					onClick={onClick}
				>
					{i18n._(link.label)}
				</LocalizedLink>
			);
		}

		return (
			<a key={link.id} href={link.href} className={className} onClick={onClick}>
				{i18n._(link.label)}
			</a>
		);
	};

	return (
		<header className={`${styles.header} ${scrolled ? styles.scrolled : ""}`}>
			<div className={styles.container}>
				<LocalizedLink
					to="/"
					className={styles.logoWrapper}
					aria-label="Nitrobase Home"
				>
					<img
						src={
							isDark
								? "/assets/landing/logo-dark.svg"
								: "/assets/landing/logo-light.svg"
						}
						alt="Nitrobase Logo"
						className={styles.logoImage}
					/>
				</LocalizedLink>

				<nav className={styles.navLinks} aria-label="Main Navigation">
					{NAV_LINKS.map((link) => renderNavLink(link, styles.navLink))}
				</nav>

				<div className={styles.actions}>
					<div className={styles.desktopActions}>
						<Menu shadow="md" width={180} position="bottom-end" radius="md">
							<Menu.Target>
								<ActionIcon
									variant="default"
									size="lg"
									radius="md"
									aria-label={i18n._("Switch language")}
								>
									<LocaleFlag locale={activeLocale} shape="circle" size={20} />
								</ActionIcon>
							</Menu.Target>
							<Menu.Dropdown p={6}>
								{locales.map((loc) => {
									const isActive = activeLocale === loc.code;
									return (
										<Menu.Item
											key={loc.code}
											onClick={() => switchLocale(loc.code)}
											className={
												isActive
													? styles.langMenuItemActive
													: styles.langMenuItem
											}
											leftSection={
												<LocaleFlag locale={loc.code} shape="rect" />
											}
											rightSection={
												isActive ? (
													<Check size={14} className={styles.langCheckIcon} />
												) : null
											}
											aria-current={isActive ? "true" : undefined}
										>
											{loc.nativeName}
										</Menu.Item>
									);
								})}
							</Menu.Dropdown>
						</Menu>

						<ActionIcon
							variant="default"
							size="lg"
							radius="md"
							onClick={toggleColorScheme}
							aria-label={i18n._("Toggle theme")}
						>
							{isDark ? <Sun size={18} /> : <Moon size={18} />}
						</ActionIcon>

						<ActionIcon
							component="a"
							href={SITE_IDENTITY.discordUrl}
							target="_blank"
							rel="noopener noreferrer"
							variant="default"
							size="lg"
							radius="md"
							aria-label={i18n._("Discord")}
						>
							<DiscordIcon size={18} />
						</ActionIcon>

						<ActionIcon
							component="a"
							href={SITE_IDENTITY.githubUrl}
							target="_blank"
							rel="noopener noreferrer"
							variant="default"
							size="lg"
							radius="md"
							aria-label={i18n._("GitHub")}
						>
							<GitHubIcon size={18} />
						</ActionIcon>

						<LocalizedLink
							to="/docs/getting-started/quickstart-vps"
							className={styles.primaryBtn}
						>
							{i18n._("Get Started")}
						</LocalizedLink>
					</div>

					<div className={styles.mobileMenu}>
						<Burger
							opened={opened}
							onClick={() => setOpened((prev) => !prev)}
							size="sm"
							aria-label={i18n._("Toggle navigation")}
						/>
					</div>
				</div>
			</div>

			<Drawer
				opened={opened}
				position="right"
				offset={10}
				radius="md"
				onClose={() => setOpened(false)}
				size="sm"
				title={
					<img
						src={
							isDark
								? "/assets/landing/logo-dark.svg"
								: "/assets/landing/logo-light.svg"
						}
						alt="Nitrobase Logo"
						className={styles.logoImage}
					/>
				}
				padding="lg"
			>
				<div className={styles.drawerContent}>
					<nav className={styles.drawerNavLinks} aria-label="Mobile Navigation">
						{NAV_LINKS.map((link) =>
							renderNavLink(link, styles.drawerNavLink, () => setOpened(false)),
						)}
					</nav>

					<Stack gap={12} className={styles.drawerMetaControls}>
						<Group justify="space-between" w="100%">
							<Text className={styles.drawerMetaText}>
								{i18n._("Appearance")}
							</Text>
							<SegmentedControl
								value={colorScheme}
								onChange={(val) => {
									if (val === "dark" || val === "light") {
										setColorScheme(val);
									}
								}}
								data={[
									{ label: i18n._("Dark"), value: "dark" },
									{ label: i18n._("Light"), value: "light" },
								]}
								size="xs"
								radius="md"
							/>
						</Group>

						<Group justify="space-between" w="100%">
							<Text className={styles.drawerMetaText}>
								{i18n._("Language")}
							</Text>
							<Select
								value={activeLocale}
								onChange={(val) => {
									if (val && isValidLocale(val)) {
										switchLocale(val);
									}
								}}
								data={locales.map((l) => ({
									label: l.nativeName,
									value: l.code,
								}))}
								leftSection={
									<LocaleFlag locale={activeLocale} shape="circle" size={16} />
								}
								leftSectionWidth={34}
								renderOption={({ option, checked }) => (
									<Group gap={8} justify="space-between" w="100%" wrap="nowrap">
										<Group gap={8} wrap="nowrap">
											<LocaleFlag
												locale={resolveLocale(option.value)}
												shape="rect"
												size={18}
											/>
											<span
												className={
													checked ? styles.langOptionActive : undefined
												}
											>
												{option.label}
											</span>
										</Group>
										{checked && (
											<Check size={14} className={styles.langCheckIcon} />
										)}
									</Group>
								)}
								size="xs"
								radius="md"
								w={165}
								allowDeselect={false}
								aria-label={i18n._("Language")}
								comboboxProps={{ withinPortal: true, zIndex: 400 }}
							/>
						</Group>
					</Stack>

					<div className={styles.drawerActions}>
						<a
							href={SITE_IDENTITY.discordUrl}
							target="_blank"
							rel="noopener noreferrer"
							className={styles.drawerSignInBtn}
							onClick={() => setOpened(false)}
						>
							<Group gap={8} justify="center">
								<DiscordIcon size={18} />
								<span>{i18n._("Discord")}</span>
							</Group>
						</a>
						<a
							href={SITE_IDENTITY.githubUrl}
							target="_blank"
							rel="noopener noreferrer"
							className={styles.drawerSignInBtn}
							onClick={() => setOpened(false)}
						>
							<Group gap={8} justify="center">
								<GitHubIcon size={18} />
								<span>{i18n._("GitHub")}</span>
							</Group>
						</a>
						<LocalizedLink
							to="/docs/getting-started/quickstart-vps"
							className={styles.drawerPrimaryBtn}
							onClick={() => setOpened(false)}
						>
							{i18n._("Get Started")}
						</LocalizedLink>
					</div>
				</div>
			</Drawer>
		</header>
	);
}
