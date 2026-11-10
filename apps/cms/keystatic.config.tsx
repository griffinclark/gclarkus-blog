import { collection, config, fields, singleton } from '@keystatic/core';
import { block, inline } from '@keystatic/core/content-components';
import { normalizePostTitle } from '../../shared/post-title';

const blogUrl = import.meta.env.PUBLIC_BLOG_URL || 'http://127.0.0.1:4321';

function slugifyTitle(title: string) {
  return title
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

const postTitleField = fields.slug({
  name: {
    label: 'Page title',
    description: 'The headline shown on the post, in lists, and in RSS.',
    validation: { isRequired: true },
  },
  slug: {
    label: 'Link',
    description: 'Generated for new posts. Editing a saved title keeps its link.',
    generate: (title) => slugifyTitle(normalizePostTitle(title)),
  },
});

const normalizedPostTitleField: typeof postTitleField = {
  ...postTitleField,
  validate(value, options) {
    return postTitleField.validate({ ...value, name: normalizePostTitle(value.name) }, options);
  },
  serializeWithSlug(value) {
    return postTitleField.serializeWithSlug({ ...value, name: normalizePostTitle(value.name) });
  },
};

function getVideoEmbedUrl(source: string | null) {
  if (!source) return null;

  try {
    const url = new URL(source);
    const hostname = url.hostname.replace(/^www\./, '');
    let videoId = '';

    if (hostname === 'loom.com' || hostname.endsWith('.loom.com')) {
      videoId = url.pathname.match(/^\/(?:share|embed)\/([A-Za-z0-9_-]+)/)?.[1] || '';
      if (/^[A-Za-z0-9_-]{16,}$/.test(videoId)) {
        return `https://www.loom.com/embed/${videoId}`;
      }
    }

    if (hostname === 'youtu.be') {
      videoId = url.pathname.split('/').filter(Boolean)[0] || '';
    } else if (hostname === 'youtube.com' || hostname.endsWith('.youtube.com')) {
      videoId =
        url.searchParams.get('v') ||
        url.pathname.match(/^\/(?:embed|shorts)\/([^/?#]+)/)?.[1] ||
        '';
    }

    if (/^[A-Za-z0-9_-]{6,}$/.test(videoId)) {
      return `https://www.youtube-nocookie.com/embed/${videoId}`;
    }

    if (hostname === 'vimeo.com' || hostname.endsWith('.vimeo.com')) {
      const vimeoId = url.pathname.match(/\/(?:video\/)?(\d+)/)?.[1] || '';
      if (/^\d+$/.test(vimeoId)) {
        return `https://player.vimeo.com/video/${vimeoId}`;
      }
    }
  } catch {
    return null;
  }

  return null;
}

function VideoPreview({
  value,
}: {
  value: { readonly url: string | null; readonly title: string; readonly caption: string };
}) {
  const embedUrl = getVideoEmbedUrl(value.url);

  return (
    <figure
      style={{
        margin: 0,
        overflow: 'hidden',
        border: '1px solid color-mix(in srgb, currentColor 18%, transparent)',
        borderRadius: 10,
        background: 'color-mix(in srgb, currentColor 5%, transparent)',
      }}
    >
      {embedUrl ? (
        <iframe
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          allowFullScreen
          loading="lazy"
          src={embedUrl}
          style={{ display: 'block', width: '100%', aspectRatio: '16 / 9', border: 0 }}
          title={value.title || 'Video preview'}
        />
      ) : (
        <div style={{ padding: 24 }}>
          <strong>{value.title || 'Video'}</strong>
          <p style={{ margin: '8px 0 0', opacity: 0.7 }}>
            Paste a Loom, YouTube, or Vimeo link to preview it here.
          </p>
        </div>
      )}
      {value.caption && (
        <figcaption style={{ padding: '12px 16px', fontSize: 14, opacity: 0.72 }}>
          {value.caption}
        </figcaption>
      )}
    </figure>
  );
}

function PostVideoPreview({ url }: { url: string | null }) {
  if (!url) {
    return (
      <p
        style={{
          margin: '10px 0 0',
          color: 'color-mix(in srgb, currentColor 68%, transparent)',
          fontSize: 12,
          lineHeight: 1.5,
        }}
      >
        Add a public Loom, YouTube, or Vimeo link to turn this into a video-first post.
      </p>
    );
  }

  const embedUrl = getVideoEmbedUrl(url);
  return (
    <section
      style={{
        marginTop: 12,
        overflow: 'hidden',
        border: '1px solid color-mix(in srgb, currentColor 18%, transparent)',
        borderRadius: 8,
        background: '#101211',
        color: '#f2f1ee',
      }}
    >
      {embedUrl ? (
        <>
          <iframe
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            allowFullScreen
            loading="lazy"
            src={embedUrl}
            style={{ display: 'block', width: '100%', aspectRatio: '16 / 9', border: 0 }}
            title="Post video preview"
          />
          <div style={{ padding: '11px 13px', borderTop: '4px solid #ed4d0b' }}>
            <strong
              style={{
                display: 'block',
                fontSize: 11,
                letterSpacing: '0.08em',
                textTransform: 'uppercase',
              }}
            >
              Video-first post
            </strong>
            <span style={{ display: 'block', marginTop: 5, fontSize: 11, lineHeight: 1.45, opacity: 0.7 }}>
              This video leads the page and its poster frame becomes the cover automatically.
            </span>
          </div>
        </>
      ) : (
        <p style={{ margin: 0, padding: 14, fontSize: 12, lineHeight: 1.5 }}>
          This link can’t be embedded. Use a public Loom, YouTube, or Vimeo URL.
        </p>
      )}
    </section>
  );
}

const postVideoUrlField = (() => {
  const field = fields.url({
    label: 'Video link',
    description: 'Optional. Makes the video the lead story and uses its frame as the cover.',
  });

  return {
    ...field,
    Input(props: Parameters<typeof field.Input>[0]) {
      return (
        <>
          <field.Input {...props} />
          <PostVideoPreview url={props.value} />
        </>
      );
    },
  };
})();

function ChecklistPreview({
  value,
}: {
  value: {
    readonly title: string;
    readonly description: string;
    readonly items: readonly string[];
  };
}) {
  return (
    <section
      style={{
        overflow: 'hidden',
        border: '1px solid color-mix(in srgb, currentColor 26%, transparent)',
        background: 'color-mix(in srgb, currentColor 4%, transparent)',
      }}
    >
      <header
        style={{
          display: 'grid',
          gap: 8,
          padding: '20px 22px',
          borderBottom: '1px solid color-mix(in srgb, currentColor 18%, transparent)',
        }}
      >
        <small style={{ fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase' }}>
          Interactive checklist
        </small>
        <strong style={{ fontSize: 22 }}>{value.title || 'Untitled checklist'}</strong>
        {value.description && <span style={{ opacity: 0.72 }}>{value.description}</span>}
      </header>
      <ol style={{ display: 'grid', gap: 0, margin: 0, padding: 0, listStyle: 'none' }}>
        {value.items.length ? (
          value.items.map((item, index) => (
            <li
              key={`${item}-${index}`}
              style={{
                display: 'flex',
                gap: 12,
                alignItems: 'center',
                padding: '13px 22px',
                borderBottom:
                  index === value.items.length - 1
                    ? 0
                    : '1px solid color-mix(in srgb, currentColor 12%, transparent)',
              }}
            >
              <span
                aria-hidden="true"
                style={{
                  width: 18,
                  height: 18,
                  flex: '0 0 auto',
                  border: '1px solid currentColor',
                }}
              />
              <span>{item || 'New checkbox'}</span>
            </li>
          ))
        ) : (
          <li style={{ padding: '16px 22px', opacity: 0.65 }}>Add at least one checkbox.</li>
        )}
      </ol>
    </section>
  );
}

function BlogMark({ colorScheme }: { colorScheme: 'light' | 'dark' }) {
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

const publicationStatusField = {
  ...fields.checkbox({
    label: 'Status',
    defaultValue: true,
  }),
  // Publication is controlled by the editor header, where Save draft and
  // Publish can be presented as separate, explicit actions.
  Input() {
    return null;
  },
};

export default config({
  storage: {
    kind: 'github',
    repo: 'griffinclark/gclarkus-blog',
    pathPrefix: 'apps/blog',
  },
  ui: {
    brand: {
      name: "Griffin's blog",
      mark: BlogMark,
    },
    navigation: {
      Workspace: ['posts', 'about'],
    },
  },
  singletons: {
    about: singleton({
      label: 'About page',
      path: 'src/content/pages/about',
      entryLayout: 'content',
      format: { contentField: 'body' },
      previewUrl: `${blogUrl}/about/`,
      schema: {
        title: fields.text({
          label: 'Page heading',
          description: 'The name or heading shown at the top of the About page.',
          validation: { isRequired: true },
        }),
        description: fields.text({
          label: 'Search description',
          description: 'Used in search results and social previews.',
          multiline: true,
          validation: {
            isRequired: true,
            length: { min: 20, max: 160 },
          },
        }),
        portrait: fields.image({
          label: 'Portrait',
          description: 'A portrait-oriented photo works best.',
          directory: 'src/assets',
          publicPath: '@assets/',
          validation: { isRequired: true },
        }),
        portraitAlt: fields.text({
          label: 'Portrait description',
          description: 'Describe the photo for people using screen readers.',
          multiline: true,
          validation: { isRequired: true },
        }),
        body: fields.markdoc({
          label: 'About page',
          extension: 'mdoc',
          components: {
            socialLinks: inline({
              label: 'Social links',
              description: 'Your GitHub and LinkedIn profile buttons.',
              schema: {},
              ContentView() {
                return <span style={{ fontWeight: 600 }}>GitHub · LinkedIn</span>;
              },
            }),
          },
        }),
      },
    }),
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
        title: normalizedPostTitleField,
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
          label: 'Publication date',
          description:
            'The date shown to readers. Publishing a future-dated page will move this to today.',
          defaultValue: { kind: 'today' },
          validation: { isRequired: true },
        }),
        tags: fields.array(fields.text({ label: 'Tag' }), {
          label: 'Topics',
          itemLabel: (props) => props.value || 'New topic',
        }),
        draft: publicationStatusField,
        video: postVideoUrlField,
        cover: fields.image({
          label: 'Fallback cover',
          description:
            'Optional. Used for text posts, or if a video service cannot provide a poster frame.',
          directory: 'public/images/posts',
          publicPath: '/images/posts/',
        }),
        body: fields.markdoc({
          label: 'Page',
          extension: 'mdoc',
          components: {
            checklist: block({
              label: 'Checklist',
              description:
                'Insert an interactive checklist readers can complete, view fullscreen, and download as a PDF.',
              schema: {
                title: fields.text({
                  label: 'Checklist title',
                  description: 'The heading shown at the top of this checklist.',
                  validation: { isRequired: true },
                }),
                description: fields.text({
                  label: 'Description',
                  description: 'Explain what the reader will accomplish with this checklist.',
                  multiline: true,
                  validation: {
                    isRequired: true,
                    length: { min: 20, max: 300 },
                  },
                }),
                items: fields.array(
                  fields.text({
                    label: 'Checkbox label',
                    validation: { isRequired: true },
                  }),
                  {
                    label: 'Checkboxes',
                    description: 'Add, remove, and reorder the steps readers can check off.',
                    itemLabel: (props) => props.value || 'New checkbox',
                    validation: { length: { min: 1 } },
                  },
                ),
              },
              ContentView: ChecklistPreview,
            }),
            video: block({
              label: 'Video',
              description: 'Embed a Loom, YouTube, or Vimeo video.',
              schema: {
                url: fields.url({
                  label: 'Video link',
                  description: 'Paste a Loom, YouTube, or Vimeo URL.',
                  validation: { isRequired: true },
                }),
                title: fields.text({
                  label: 'Title',
                  description: 'Describes the video for screen readers.',
                }),
                caption: fields.text({
                  label: 'Caption',
                  description: 'Optional context shown below the video.',
                  multiline: true,
                }),
              },
              ContentView: VideoPreview,
            }),
          },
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
