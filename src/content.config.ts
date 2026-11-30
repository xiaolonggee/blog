import { glob } from 'astro/loaders'
import { z } from 'astro/zod'
import { defineCollection } from 'astro:content'
import { momentRecordSchema } from '@hyoban/data-spec'
import { getDataRoot } from '@/data/store'

const description = z.string().trim().min(1)

const posts = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/posts' }),
  schema: z.object({
    title: z.string(),
    // YAML may parse bare YYYY-MM-DD as a Date; coerce to the date slug string.
    link: z.union([z.string(), z.date().transform((d) => d.toISOString().slice(0, 10))]),
    description,
    ogImage: z.url({ protocol: /^https?$/ }).optional(),
    ogDescription: description.optional(),
    pubDate: z.coerce.date(),
    // Set by scripts/issues-to-posts.ts. Hand-written posts omit them.
    issue: z.number().int().positive().optional(),
    labels: z.array(z.string().trim().min(1)).optional(),
    top: z.boolean().optional(),
  }),
})

const pages = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/pages' }),
  schema: z.object({
    title: z.string(),
    link: z.string(),
    description,
    ogImage: z.url({ protocol: /^https?$/ }).optional(),
    ogDescription: description.optional(),
  }),
})

// The recording app's Moments, one JSON file each, in the shape @hyoban/data-spec gives:
// data/moments, or the API's snapshot when the build fetched one.
const moments = defineCollection({
  loader: glob({ pattern: '**/*.json', base: `${getDataRoot()}/moments` }),
  schema: momentRecordSchema,
})

export const collections = { posts, pages, moments }
