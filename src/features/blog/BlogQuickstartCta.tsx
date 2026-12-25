import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import { useLingui } from "@lingui/react";
import {
	Box,
	Button,
	Code,
	CopyButton,
	Group,
	Text,
	Title,
	Tooltip,
} from "@mantine/core";
import { ArrowUpRight, Check, Copy, Terminal } from "lucide-react";
import { DiscordIcon } from "#/components/shared/DiscordIcon";
import { LocalizedLink } from "#/libs/i18n";
import { SITE_IDENTITY } from "#/libs/seo";

const INSTALL_COMMAND =
	"curl -fsSL https://nitrobase.app/install.sh | sudo bash";

interface InternalDocLink {
	id: string;
	slug: string;
	label: MessageDescriptor;
}

const CORE_DOC_LINKS: readonly InternalDocLink[] = [
	{
		id: "quickstart",
		slug: "getting-started/quickstart-vps",
		label: msg({ id: "Quickstart on VPS" }),
	},
	{
		id: "supabase",
		slug: "guides/supabase-self-hosting",
		label: msg({ id: "Self-hosting Supabase" }),
	},
	{
		id: "restore-drills",
		slug: "backup-recovery/restore-drills",
		label: msg({ id: "Restore Drills" }),
	},
	{
		id: "mcp-server",
		slug: "api-reference/mcp-server",
		label: msg({ id: "MCP Server (AI Agents)" }),
	},
];

interface BlogQuickstartCtaProps {
	styles: Record<string, string>;
}

/**
 * End-of-article CTA card with 1-line install snippet and internal links to core docs.
 */
export function BlogQuickstartCta({ styles }: BlogQuickstartCtaProps) {
	const { i18n } = useLingui();

	return (
		<aside className={styles.ctaCard}>
			<div className={styles.ctaHeader}>
				<Title order={3} className={styles.ctaTitle}>
					{i18n._("Ready to self-host Supabase & apps on your own VPS?")}
				</Title>
				<Text className={styles.ctaDescription}>
					{i18n._(
						"Install Nitrobase in under 5 minutes with automated Docker, Traefik v3 SSL, AES-256-GCM secrets, and verified backups.",
					)}
				</Text>
			</div>

			<Box className={styles.ctaCliBox}>
				<Terminal size={14} className={styles.ctaCliIcon} aria-hidden="true" />
				<Code className={styles.ctaCliCode}>{INSTALL_COMMAND}</Code>
				<CopyButton value={INSTALL_COMMAND} timeout={2000}>
					{({ copied, copy }) => (
						<Tooltip
							label={
								copied ? i18n._("Copied!") : i18n._("Copy install command")
							}
						>
							<Button
								type="button"
								size="xs"
								variant="subtle"
								onClick={copy}
								className={styles.ctaCopyBtn}
								aria-label={i18n._("Copy install command")}
							>
								{copied ? (
									<Check size={14} color="#10b981" />
								) : (
									<Copy size={14} />
								)}
							</Button>
						</Tooltip>
					)}
				</CopyButton>
			</Box>

			<Group gap={8} wrap="wrap" className={styles.ctaLinks}>
				{CORE_DOC_LINKS.map((item) => (
					<LocalizedLink
						key={item.id}
						to={`/docs/${item.slug}`}
						className={styles.ctaDocLink}
					>
						<span>{i18n._(item.label)}</span>
						<ArrowUpRight size={13} aria-hidden="true" />
					</LocalizedLink>
				))}
				<a
					href={SITE_IDENTITY.discordUrl}
					target="_blank"
					rel="noopener noreferrer"
					className={styles.ctaDocLink}
				>
					<DiscordIcon size={14} />
					<span>{i18n._("Join Discord")}</span>
					<ArrowUpRight size={13} aria-hidden="true" />
				</a>
			</Group>
		</aside>
	);
}
