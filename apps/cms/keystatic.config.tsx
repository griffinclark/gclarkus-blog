import { collection, config, fields } from '@keystatic/core';

const blogUrl = import.meta.env.PUBLIC_BLOG_URL || 'http://127.0.0.1:4321';

function NotebookMark({ colorScheme }: { colorScheme: 'light' | 'dark' }) {
  const ink = colorScheme === 'dark' ? '#f2f1ee' : '#2f2f2f';
  const paper = colorScheme === 'dark' ? '#252525' : '#ffffff';

  return (
    <svg
      aria-hidden="true"
      fill="none"
      height="24"
      viewBox="0 0 24 24"
      width="24"
      xmlns="http://www.w3.org/2000/svg"
    >
      <path
        d="M5.75 3.75h8.9l3.6 3.6v12.9H5.75V3.75Z"
        fill={paper}
        stroke={ink}
        strokeLinejoin="round"
        strokeWidth="1.5"
      />
      <path d="M14.5 3.9v3.75h3.6" stroke={ink} strokeLinejoin="round" strokeWidth="1.5" />
      <path d="M9 11h6M9 14h6M9 17h4" stroke={ink} strokeLinecap="round" strokeWidth="1.5" />
    </svg>
  );
}

export default config({
  storage: {
    kind: 'github',
    repo: 'griffinclark/gclarkus-blog',
    pathPrefix: 'apps/blog',
  },
  ui: {
    brand: {
      name: "Griffin's notebook",
      mark: NotebookMark,
    },
    navigation: {
      Workspace: ['posts'],
    },
  },
  collections: {
    posts: collection({
      label: 'Pages',
      path: 'src/content/posts/*',
      slugField: 'title',
      entryLayout: 'content',
      columns: ['title', 'publishedOn', 'draft'],
      format: { contentField: 'body' },
      previewUrl: `${blogUrl}/posts/{slug}/`,
      schema: {
        title: fields.slug({
          name: {
            label: 'Page title',
            description: 'The headline readers see on the published page.',
            validation: { isRequired: true },
          },
          slug: {
            label: 'Link',
            description: 'The page address: /posts/your-slug/.',
          },
        }),
        description: fields.text({
          label: 'Summary',
          description: 'Shown in page lists, search results, and RSS.',
          multiline: true,
          validation: {
            isRequired: true,
            length: { min: 20, max: 240 },
          },
        }),
        publishedOn: fields.date({
          label: 'Publish on',
          description: 'Future-dated posts stay hidden until the next build after this date.',
          validation: { isRequired: true },
        }),
        tags: fields.array(fields.text({ label: 'Tag' }), {
          label: 'Topics',
          itemLabel: (props) => props.value || 'New topic',
        }),
        draft: fields.checkbox({
          label: 'Keep private',
          description: 'Private pages are excluded from the public site and RSS feed.',
          defaultValue: true,
        }),
        cover: fields.image({
          label: 'Cover',
          description: 'Optional. A wide landscape image works best.',
          directory: 'public/images/posts',
          publicPath: '/images/posts/',
        }),
        body: fields.markdoc({
          label: 'Page',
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
