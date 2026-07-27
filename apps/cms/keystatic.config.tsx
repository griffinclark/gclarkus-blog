import { collection, config, fields, singleton } from '@keystatic/core';
import { block, inline } from '@keystatic/core/content-components';

const blogUrl = import.meta.env.PUBLIC_BLOG_URL || 'http://127.0.0.1:4321';

function slugifyTitle(title: string) {
  return title
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

function getVideoEmbedUrl(source: string | null) {
  if (!source) return null;

  try {
    const url = new URL(source);
    const hostname = url.hostname.replace(/^www\./, '');
    let videoId = '';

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
            Paste a YouTube or Vimeo link to preview it here.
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
      Workspace: ['posts', 'checklist', 'about'],
    },
  },
  singletons: {
    checklist: singleton({
      label: 'Checklist',
      path: 'src/content/checklists/checklist',
      entryLayout: 'form',
      format: { data: 'json' },
      previewUrl: `${blogUrl}/checklist/`,
      schema: {
        title: fields.text({
          label: 'Checklist title',
          description: 'The main heading readers see on the checklist.',
          validation: { isRequired: true },
        }),
        description: fields.text({
          label: 'Description',
          description: 'A short introduction explaining what this checklist helps readers do.',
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
    }),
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
        title: fields.slug({
          name: {
            label: 'Page title',
            description: 'The headline readers see on the published page.',
            validation: { isRequired: true },
          },
          slug: {
            label: 'Link',
            description: 'Generated automatically from the page title.',
            generate: slugifyTitle,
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
        cover: fields.image({
          label: 'Cover',
          description: 'Optional. A wide landscape image works best.',
          directory: 'public/images/posts',
          publicPath: '/images/posts/',
        }),
        body: fields.markdoc({
          label: 'Page',
          extension: 'mdoc',
          components: {
            video: block({
              label: 'Video',
              description: 'Embed a YouTube or Vimeo video.',
              schema: {
                url: fields.url({
                  label: 'Video link',
                  description: 'Paste a YouTube or Vimeo URL.',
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
