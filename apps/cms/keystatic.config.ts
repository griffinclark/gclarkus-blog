import { collection, config, fields } from '@keystatic/core';

const blogUrl = import.meta.env.PUBLIC_BLOG_URL || 'http://127.0.0.1:4321';

export default config({
  storage: {
    kind: 'github',
    repo: 'griffinclark/gclarkus-blog',
    pathPrefix: 'apps/blog',
  },
  ui: {
    brand: { name: 'gclark.us — Writing desk' },
    navigation: {
      Publish: ['posts'],
    },
  },
  collections: {
    posts: collection({
      label: 'Posts',
      path: 'src/content/posts/*',
      slugField: 'title',
      columns: ['title', 'publishedOn', 'draft', 'featured'],
      format: { contentField: 'body' },
      previewUrl: `${blogUrl}/posts/{slug}/`,
      schema: {
        title: fields.slug({
          name: {
            label: 'Title',
            description: 'The headline readers will see.',
            validation: { isRequired: true },
          },
          slug: {
            label: 'URL slug',
            description: 'Used in /posts/your-slug/.',
          },
        }),
        description: fields.text({
          label: 'Deck',
          description: 'A short summary for lists, search results, and RSS.',
          multiline: true,
          validation: {
            isRequired: true,
            length: { min: 20, max: 240 },
          },
        }),
        publishedOn: fields.date({
          label: 'Publish date',
          description: 'Future-dated posts stay hidden until the next build after this date.',
          validation: { isRequired: true },
        }),
        tags: fields.array(fields.text({ label: 'Tag' }), {
          label: 'Tags',
          itemLabel: (props) => props.value || 'New tag',
        }),
        draft: fields.checkbox({
          label: 'Draft',
          description: 'Draft posts are excluded from the public site and RSS feed.',
          defaultValue: true,
        }),
        featured: fields.checkbox({
          label: 'Feature on the homepage',
          description: 'The newest featured post receives the large homepage treatment.',
          defaultValue: false,
        }),
        cover: fields.image({
          label: 'Cover image',
          description: 'Optional. Landscape images work best.',
          directory: 'public/images/posts',
          publicPath: '/images/posts/',
        }),
        body: fields.markdoc({
          label: 'Body',
          extension: 'md',
          options: {
            image: {
              directory: 'public/images/posts',
              publicPath: '/images/posts/',
            },
          },
        }),
      },
    }),
  },
});
