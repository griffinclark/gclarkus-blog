import { createElement } from 'react';
import { defineArrayMember, defineConfig, defineField, defineType } from 'sanity';
import { defineLocations, presentationTool } from 'sanity/presentation';
import { structureTool } from 'sanity/structure';
import { TagsInput } from './src/components/TagsInput';

const bodyMembers = [
  defineArrayMember({
    type: 'block',
    styles: [
      { title: 'Normal', value: 'normal' },
      { title: 'Heading 2', value: 'h2' },
      { title: 'Heading 3', value: 'h3' },
      { title: 'Heading 4', value: 'h4' },
      { title: 'Quote', value: 'blockquote' },
    ],
    of: [defineArrayMember({ name: 'socialLinks', title: 'Social links', type: 'object', fields: [{ name: 'label', type: 'string', hidden: true }] })],
  }),
  defineArrayMember({
    type: 'image',
    options: { hotspot: true },
    fields: [{ name: 'alt', type: 'string', title: 'Alt text' }],
  }),
  defineArrayMember({
    name: 'externalImage', title: 'Image from URL', type: 'object',
    fields: [
      defineField({
        name: 'url', type: 'string',
        validation: rule => rule.required().custom(value => {
          if (!value || /^\/(?!\/)/.test(value) || /^https:\/\//.test(value)) return true;
          return 'Use an HTTPS URL or a site-relative path.';
        }),
      }),
      defineField({ name: 'alt', type: 'string' }),
      defineField({ name: 'caption', type: 'string' }),
    ],
  }),
  defineArrayMember({
    name: 'checklist', title: 'Interactive checklist', type: 'object',
    fields: [
      defineField({ name: 'title', type: 'string', validation: rule => rule.required() }),
      defineField({ name: 'description', type: 'text', rows: 2, validation: rule => rule.required() }),
      defineField({ name: 'items', type: 'array', of: [{ type: 'string' }], validation: rule => rule.required().min(1) }),
    ],
  }),
  defineArrayMember({
    name: 'video', title: 'Video embed', type: 'object',
    fields: [
      defineField({ name: 'url', type: 'url', validation: rule => rule.required().uri({ scheme: ['https'] }) }),
      defineField({ name: 'title', type: 'string' }),
      defineField({ name: 'caption', type: 'string' }),
    ],
  }),
  defineArrayMember({ name: 'separator', title: 'Divider', type: 'object', fields: [{ name: 'label', type: 'string', hidden: true }] }),
  defineArrayMember({
    name: 'codeBlock', title: 'Code block', type: 'object',
    fields: [{ name: 'language', type: 'string' }, { name: 'code', type: 'text' }],
  }),
];

const post = defineType({
  name: 'post', type: 'document', title: 'Post',
  groups: [
    { name: 'writing', title: 'Writing', default: true },
    { name: 'settings', title: 'Post settings' },
  ],
  fields: [
    defineField({ name: 'title', type: 'string', group: 'writing', validation: rule => rule.required() }),
    defineField({ name: 'body', type: 'array', group: 'writing', of: bodyMembers, validation: rule => rule.required() }),
    defineField({
      name: 'slug', type: 'slug', group: 'settings', options: { source: 'title' },
      validation: rule => rule.required().custom(value => !value?.current || /^[a-z0-9][a-z0-9-]{0,158}$/.test(value.current) || 'Use lowercase letters, numbers and hyphens.'),
    }),
    defineField({ name: 'description', title: 'Attention-grabbing hook', type: 'text', rows: 3, group: 'settings', validation: rule => rule.required() }),
    defineField({ name: 'publishedOn', title: 'Publication date', type: 'datetime', group: 'settings' }),
    defineField({ name: 'videoUrl', title: 'Featured video URL', type: 'url', group: 'settings', validation: rule => rule.uri({ scheme: ['https'] }) }),
    defineField({ name: 'cover', type: 'image', group: 'settings', options: { hotspot: true } }),
    defineField({ name: 'legacyCover', title: 'Existing cover URL', type: 'string', group: 'settings', hidden: ({ value }) => !value }),
    defineField({ name: 'tags', type: 'array', of: [{ type: 'string' }], group: 'settings', components: { input: TagsInput } }),
  ],
});

const about = defineType({
  name: 'aboutPage', type: 'document', title: 'About page',
  fields: [
    defineField({ name: 'title', type: 'string', validation: rule => rule.required() }),
    defineField({ name: 'description', title: 'Summary', type: 'text', rows: 3, validation: rule => rule.required() }),
    defineField({ name: 'portrait', type: 'image', options: { hotspot: true } }),
    defineField({ name: 'portraitAlt', type: 'string', validation: rule => rule.required() }),
    defineField({ name: 'body', type: 'array', of: bodyMembers, validation: rule => rule.required() }),
  ],
});

const reader = typeof window !== 'undefined' && window.location.origin === 'https://cms.gclark.us'
  ? 'https://gclark.us'
  : import.meta.env.PUBLIC_SANITY_PREVIEW_ORIGIN || 'https://gclark.us';

export default defineConfig({
  title: 'gclark.us',
  projectId: import.meta.env.PUBLIC_SANITY_PROJECT_ID,
  dataset: import.meta.env.PUBLIC_SANITY_DATASET,
  schema: { types: [post, about] },
  document: { newDocumentOptions: options => options.filter(option => option.templateId !== 'aboutPage') },
  tools: [{
    name: 'analytics',
    title: 'Analytics',
    component: () => createElement('a', { href: '/analytics', target: '_blank', rel: 'noopener', style: { display: 'inline-block', margin: 24 } }, 'Open analytics dashboard'),
  }],
  plugins: [
    structureTool({
      structure: S => S.list().title('Content').items([
        S.documentTypeListItem('post').title('Posts'),
        S.listItem().id('about').title('About page').child(S.document().schemaType('aboutPage').documentId('about')),
      ]),
    }),
    presentationTool({
      allowOrigins: [reader],
      previewUrl: {
        initial: reader + '/preview/about/',
        previewMode: { enable: '/api/preview/enable', disable: '/api/preview/disable' },
      },
      resolve: {
        locations: {
          post: defineLocations({
            select: { title: 'title', slug: 'slug.current' },
            resolve: doc => ({ locations: doc?.slug
              ? [{ title: doc.title || 'Untitled post', href: '/preview/posts/' + doc.slug + '/' }]
              : [] }),
          }),
          aboutPage: defineLocations({ locations: [{ title: 'About', href: '/preview/about/' }] }),
        },
      },
    }),
  ],
});
