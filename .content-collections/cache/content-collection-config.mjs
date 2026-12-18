// content-collections.ts
import { defineConfig } from "@content-collections/core";

// collections/author.ts
import { defineCollection } from "@content-collections/core";
import { z } from "zod";
var authors = defineCollection({
  name: "authors",
  directory: "contents/authors",
  include: "**/*.yaml",
  parser: "yaml",
  schema: z.object({
    name: z.string(),
    avatar: z.string().optional(),
    bio: z.string().optional(),
    email: z.string().optional(),
    website: z.string().optional(),
    twitter: z.string().optional(),
    github: z.string().optional()
  }),
  transform: (doc) => {
    const slug = doc._meta.fileName.replace(/\.yaml$/, "");
    return { ...doc, slug };
  }
});

// collections/blog.ts
import { defineCollection as defineCollection2 } from "@content-collections/core";
import { compileMarkdown } from "@content-collections/markdown";
import rehypeShiki from "@shikijs/rehype";
import remarkGfm from "remark-gfm";
import { z as z2 } from "zod";
function slugifyHeading(text) {
  return text.toLowerCase().replace(/<[^>]+>/g, "").replace(/[^\p{L}\p{N}\s-]/gu, "").trim().replace(/\s+/g, "-");
}
function extractHeadings(markdown) {
  const headings = [];
  const lines = markdown.split(/\r?\n/);
  let inCodeBlock = false;
  for (const line of lines) {
    if (/^```/.test(line.trim())) {
      inCodeBlock = !inCodeBlock;
      continue;
    }
    if (inCodeBlock) continue;
    const match = line.match(/^(#{2,3})\s+(.+)$/);
    if (match) {
      const level = match[1].length;
      const rawText = match[2].replace(/\s+#*$/, "").trim();
      const id = slugifyHeading(rawText);
      if (id) {
        headings.push({ id, text: rawText, level });
      }
    }
  }
  return headings;
}
function estimateReadingTimeMinutes(markdown) {
  const plainText = markdown.replace(/```[\s\S]*?```/g, " ").replace(/`[^`]*`/g, " ").replace(/!\[.*?\]\(.*?\)/g, " ").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/[#>*_~\-|]/g, " ").trim();
  const words = plainText ? plainText.split(/\s+/).length : 0;
  return Math.max(1, Math.ceil(words / 200));
}
var posts = defineCollection2({
  name: "posts",
  directory: "contents/blog",
  include: "**/*.md",
  schema: z2.object({
    title: z2.string(),
    description: z2.string(),
    publishedAt: z2.string(),
    updatedAt: z2.string().nullable().optional(),
    author: z2.string().default("nitrobase"),
    category: z2.enum(["release", "engineering", "tutorial", "announcement"]).default("engineering"),
    tags: z2.array(z2.string()).default([]),
    coverImage: z2.string().nullable().optional(),
    featured: z2.boolean().optional().default(false),
    draft: z2.boolean().optional().default(false)
  }),
  transform: async (doc, context) => {
    const contentWithCallouts = doc.content.replace(
      /:::(note|tip|caution|warning|info|danger)(?:\[(.*?)\])?\r?\n([\s\S]*?):::/g,
      (_, rawType, rawTitle, body) => {
        const type = rawType.toLowerCase();
        const title = rawTitle?.trim() || type.toUpperCase();
        return `<div class="docCallout docCallout-${type}"><div class="docCalloutHeader"><span class="docCalloutBadge">${type.toUpperCase()}</span><span class="docCalloutTitle">${title}</span></div><div class="docCalloutContent">

${body.trim()}

</div></div>`;
      }
    );
    const html = await compileMarkdown(
      context,
      { ...doc, content: contentWithCallouts },
      {
        allowDangerousHtml: true,
        remarkPlugins: [remarkGfm],
        rehypePlugins: [
          [
            rehypeShiki,
            {
              themes: {
                light: "github-light",
                dark: "github-dark"
              },
              defaultColor: false,
              addLanguageClass: true
            }
          ]
        ]
      }
    );
    const normalized = doc._meta.path.replace(/\\/g, "/");
    const pathParts = normalized.split("/");
    const locale = pathParts[0] || "en";
    const slug = pathParts.slice(1).join("/").replace(/\.md$/, "");
    const readingTimeMinutes = estimateReadingTimeMinutes(doc.content);
    const headings = extractHeadings(doc.content);
    return {
      ...doc,
      slug,
      locale,
      html,
      readingTimeMinutes,
      headings
    };
  }
});

// collections/docs.ts
import { defineCollection as defineCollection3 } from "@content-collections/core";
import { compileMarkdown as compileMarkdown2 } from "@content-collections/markdown";
import rehypeShiki2 from "@shikijs/rehype";
import remarkGfm2 from "remark-gfm";
import { z as z3 } from "zod";
var docs = defineCollection3({
  name: "docs",
  directory: "contents/docs",
  include: "**/*.md",
  schema: z3.object({
    title: z3.string(),
    description: z3.string().nullable().optional(),
    order: z3.number().nullable().optional()
  }),
  transform: async (doc, context) => {
    const contentWithCallouts = doc.content.replace(
      /:::(note|tip|caution|warning|info|danger)(?:\[(.*?)\])?\r?\n([\s\S]*?):::/g,
      (_, rawType, rawTitle, body) => {
        const type = rawType.toLowerCase();
        const title = rawTitle?.trim() || type.toUpperCase();
        return `<div class="docCallout docCallout-${type}"><div class="docCalloutHeader"><span class="docCalloutBadge">${type.toUpperCase()}</span><span class="docCalloutTitle">${title}</span></div><div class="docCalloutContent">

${body.trim()}

</div></div>`;
      }
    );
    const html = await compileMarkdown2(
      context,
      { ...doc, content: contentWithCallouts },
      {
        allowDangerousHtml: true,
        remarkPlugins: [remarkGfm2],
        rehypePlugins: [
          [
            rehypeShiki2,
            {
              themes: {
                light: "github-light",
                dark: "github-dark"
              },
              defaultColor: false,
              addLanguageClass: true
            }
          ]
        ]
      }
    );
    const normalized = doc._meta.path.replace(/\\/g, "/");
    const pathParts = normalized.split("/");
    const locale = pathParts[0] || "en";
    const section = pathParts.length > 2 ? pathParts[1] : "getting-started";
    const slug = pathParts.slice(1).join("/").replace(/\.md$/, "");
    return {
      ...doc,
      slug,
      locale,
      section,
      html
    };
  }
});

// collections/landing.ts
import { defineSingleton } from "@content-collections/core";
import { z as z4 } from "zod";
var techPartnerSchema = z4.object({
  id: z4.string(),
  name: z4.string(),
  logoUrl: z4.string()
});
var workflowStepSchema = z4.object({
  step: z4.number(),
  badgeKey: z4.string(),
  title: z4.string(),
  desc: z4.string(),
  imageUrl: z4.string()
});
var benefitItemSchema = z4.object({
  id: z4.string(),
  iconName: z4.enum([
    "server",
    "database",
    "refresh-cw",
    "shield-check",
    "zap",
    "grid-2x2",
    "boxes"
  ]),
  title: z4.string(),
  desc: z4.string(),
  action: z4.string(),
  tags: z4.array(z4.string()).optional()
});
var testimonialSchema = z4.object({
  id: z4.string(),
  name: z4.string(),
  role: z4.string(),
  quote: z4.string(),
  avatarUrl: z4.string()
});
var faqItemSchema = z4.object({
  id: z4.string(),
  question: z4.string(),
  answer: z4.string()
});
var landingSchema = z4.object({
  techPartners: z4.array(techPartnerSchema),
  workflowSteps: z4.array(workflowStepSchema),
  benefitItems: z4.array(benefitItemSchema),
  testimonials: z4.array(testimonialSchema),
  faqItems: z4.array(faqItemSchema)
});
var landingTechPartners = defineSingleton({
  name: "landingTechPartners",
  filePath: "contents/landing/tech-partners.yaml",
  parser: "yaml",
  schema: z4.record(
    z4.string(),
    z4.object({ techPartners: z4.array(techPartnerSchema) })
  ),
  transform: (doc) => {
    const { _meta, ...locales } = doc;
    return Object.entries(locales).reduce(
      (acc, [key, value]) => {
        acc[key] = value;
        return acc;
      },
      {}
    );
  }
});
var landingWorkflowSteps = defineSingleton({
  name: "landingWorkflowSteps",
  filePath: "contents/landing/workflow-steps.yaml",
  parser: "yaml",
  schema: z4.record(
    z4.string(),
    z4.object({ workflowSteps: z4.array(workflowStepSchema) })
  ),
  transform: (doc) => {
    const { _meta, ...locales } = doc;
    return Object.entries(locales).reduce(
      (acc, [key, value]) => {
        acc[key] = value;
        return acc;
      },
      {}
    );
  }
});
var landingFeatures = defineSingleton({
  name: "landingFeatures",
  filePath: "contents/landing/features.yaml",
  parser: "yaml",
  schema: z4.record(
    z4.string(),
    z4.object({ benefitItems: z4.array(benefitItemSchema) })
  ),
  transform: (doc) => {
    const { _meta, ...locales } = doc;
    return Object.entries(locales).reduce(
      (acc, [key, value]) => {
        acc[key] = value;
        return acc;
      },
      {}
    );
  }
});
var landingTestimonials = defineSingleton({
  name: "landingTestimonials",
  filePath: "contents/landing/testimonials.yaml",
  parser: "yaml",
  schema: z4.record(
    z4.string(),
    z4.object({ testimonials: z4.array(testimonialSchema) })
  ),
  transform: (doc) => {
    const { _meta, ...locales } = doc;
    return Object.entries(locales).reduce(
      (acc, [key, value]) => {
        acc[key] = value;
        return acc;
      },
      {}
    );
  }
});
var landingFaq = defineSingleton({
  name: "landingFaq",
  filePath: "contents/landing/faq.yaml",
  parser: "yaml",
  schema: z4.record(z4.string(), z4.object({ faqItems: z4.array(faqItemSchema) })),
  transform: (doc) => {
    const { _meta, ...locales } = doc;
    return Object.entries(locales).reduce(
      (acc, [key, value]) => {
        acc[key] = value;
        return acc;
      },
      {}
    );
  }
});

// collections/legal.ts
import { defineCollection as defineCollection4 } from "@content-collections/core";
import { compileMarkdown as compileMarkdown3 } from "@content-collections/markdown";
import { z as z5 } from "zod";
var legals = defineCollection4({
  name: "legals",
  directory: "contents/legal",
  include: "**/*.md",
  schema: z5.object({
    title: z5.string(),
    description: z5.string().optional(),
    lastUpdated: z5.union([z5.string(), z5.date()]).transform(
      (v) => typeof v === "string" ? v : v.toISOString().slice(0, 10)
    ).optional()
  }),
  transform: async (doc, context) => {
    const html = await compileMarkdown3(context, doc);
    const pathParts = doc._meta.path.replace(/\\/g, "/").split("/");
    let locale = "en";
    let slug = doc._meta.fileName.replace(/\.md$/, "");
    if (pathParts.length > 1) {
      locale = pathParts[0];
      slug = pathParts.slice(1).join("/").replace(/\.md$/, "");
    } else if (slug.includes(".")) {
      const parts = slug.split(".");
      slug = parts[0];
      locale = parts[1] || "en";
    }
    return {
      ...doc,
      slug,
      locale,
      html
    };
  }
});

// collections/settings.ts
import { defineSingleton as defineSingleton2 } from "@content-collections/core";
import z6 from "zod";
var globalSeoSchema = z6.object({
  site_name: z6.string().optional(),
  title: z6.string().optional(),
  description: z6.string().optional(),
  keywords: z6.string().optional(),
  image: z6.string().optional(),
  author: z6.string().optional(),
  twitter_handle: z6.string().optional(),
  theme_color: z6.string().optional(),
  url: z6.string().optional()
});
var globalSeo = defineSingleton2({
  name: "globalSeo",
  filePath: "contents/settings/seo.yaml",
  parser: "yaml",
  schema: z6.record(z6.string(), globalSeoSchema),
  transform: (doc) => {
    const { _meta, ...locales } = doc;
    return Object.entries(locales).reduce(
      (acc, [key, value]) => {
        acc[key] = globalSeoSchema.parse(value);
        return acc;
      },
      {}
    );
  }
});

// content-collections.ts
var content_collections_default = defineConfig({
  content: [
    authors,
    posts,
    docs,
    legals,
    globalSeo,
    landingTechPartners,
    landingWorkflowSteps,
    landingFeatures,
    landingTestimonials,
    landingFaq
  ]
});
export {
  content_collections_default as default
};
