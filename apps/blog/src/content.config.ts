import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const posts = defineCollection({
  loader: glob({
    base: './src/content/posts',
    pattern: '**/*.{md,mdoc}',
  }),
  schema: z.object({
    title: z.string(),
    description: z.string(),
    publishedOn: z.coerce.date(),
    tags: z.array(z.string()).default([]),
    draft: z.boolean().default(false),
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

const checklists = defineCollection({
  loader: glob({
    base: './src/content/checklists',
    pattern: '**/*.json',
  }),
  schema: z.object({
    title: z.string().min(1),
    description: z.string().min(1),
    items: z.array(z.string().min(1)).min(1),
  }),
});

export const collections = { checklists, pages, posts };
