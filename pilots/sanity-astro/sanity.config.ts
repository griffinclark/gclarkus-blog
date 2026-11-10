import { defineArrayMember, defineConfig, defineField, defineType } from 'sanity';
import { defineLocations, presentationTool } from 'sanity/presentation';
import { structureTool } from 'sanity/structure';

const post = defineType({
  name: 'post',
  type: 'document',
  title: 'Post',
  groups: [
    { name: 'writing', title: 'Writing', default: true },
    { name: 'settings', title: 'Post settings' },
  ],
  fields: [
    defineField({ name: 'title', type: 'string', group: 'writing', validation: rule => rule.required() }),
    defineField({
      name: 'body',
      type: 'array',
      group: 'writing',
      of: [
        defineArrayMember({ type: 'block' }),
        defineArrayMember({
          type: 'image',
          options: { hotspot: true },
          fields: [{ name: 'alt', type: 'string', title: 'Alt text' }],
        }),
        defineArrayMember({
          name: 'externalImage',
          title: 'Image from URL',
          type: 'object',
          fields: [
            defineField({ name: 'url', type: 'url', validation: rule => rule.required().uri({ scheme: ['https'] }) }),
            defineField({ name: 'alt', type: 'string', validation: rule => rule.required() }),
          ],
        }),
        defineArrayMember({
          name: 'checklist',
          type: 'object',
          fields: [
            defineField({ name: 'title', type: 'string', validation: rule => rule.required() }),
            defineField({ name: 'description', type: 'text', rows: 2, validation: rule => rule.required() }),
            defineField({ name: 'items', type: 'array', of: [{ type: 'string' }], validation: rule => rule.required().min(1) }),
          ],
        }),
        defineArrayMember({
          name: 'video',
          type: 'object',
          fields: [
            defineField({ name: 'url', type: 'url', validation: rule => rule.required().uri({ scheme: ['https'] }) }),
            defineField({ name: 'title', type: 'string' }),
            defineField({ name: 'caption', type: 'string' }),
          ],
        }),
      ],
      validation: rule => rule.required(),
    }),
    defineField({
      name: 'slug',
      type: 'slug',
      group: 'settings',
      options: { source: 'title' },
      validation: rule => rule.required(),
    }),
    defineField({ name: 'description', title: 'Summary', type: 'text', rows: 3, group: 'settings', validation: rule => rule.required() }),
    defineField({ name: 'publishedOn', title: 'Publication date', type: 'datetime', group: 'settings' }),
    defineField({ name: 'videoUrl', title: 'Featured video URL', type: 'url', group: 'settings', validation: rule => rule.uri({ scheme: ['https'] }) }),
    defineField({ name: 'cover', type: 'image', group: 'settings', options: { hotspot: true } }),
    defineField({ name: 'tags', type: 'array', of: [{ type: 'string' }], group: 'settings' }),
  ],
});

export default defineConfig({
  name: 'editorial-pilot',
  title: 'gclark.us · Editorial pilot',
  projectId: import.meta.env.PUBLIC_SANITY_PILOT_PROJECT_ID,
  dataset: import.meta.env.PUBLIC_SANITY_PILOT_DATASET || 'production',
  schema: { types: [post] },
  plugins: [
    structureTool(),
    presentationTool({
      previewUrl: {
        initial: '/preview/',
        previewMode: { enable: '/api/preview/enable', disable: '/api/preview/disable' },
      },
      resolve: {
        locations: {
          post: defineLocations({
            select: { title: 'title', slug: 'slug.current' },
            resolve: doc => ({
              locations: doc?.slug
                ? [{ title: doc.title || 'Untitled post', href: '/preview/' + doc.slug + '/' }]
                : [],
            }),
          }),
        },
      },
    }),
  ],
});
