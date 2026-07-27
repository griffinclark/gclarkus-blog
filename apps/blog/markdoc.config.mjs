import { component, defineMarkdocConfig } from '@astrojs/markdoc/config';

export default defineMarkdocConfig({
  tags: {
    video: {
      render: component('./src/components/VideoEmbed.astro'),
      attributes: {
        url: { type: String, required: true },
        title: { type: String },
        caption: { type: String },
      },
    },
    socialLinks: {
      render: component('./src/components/SocialLinks.astro'),
    },
  },
});
