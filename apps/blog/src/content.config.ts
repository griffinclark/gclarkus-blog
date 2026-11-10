import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';
import { normalizePostTitle } from '../../../shared/post-title';

const posts = defineCollection({
  loader: glob({
    base: './src/content/posts',
    pattern: '**/*.{md,mdoc}',
  }),
  schema: z.object({
    title: z.string().transform(normalizePostTitle).pipe(z.string().min(1)),
    description: z.string(),
    publishedOn: z.coerce.date(),
    tags: z.array(z.string()).default([]),
    draft: z.boolean().default(false),
    video: z.url().optional(),
    cover: z.string().optional(),
  }),
});

const pages = defineCollection({
  loader: glob({
    base: './src/content/pages',
    pattern: '**/*.{md,mdoc}',
  }),
  schema: ({ image }) =>
    z.object({
      title: z.string(),
      description: z.string(),
      portrait: image(),
      portraitAlt: z.string(),
    }),
});

export const collections = { pages, posts };
