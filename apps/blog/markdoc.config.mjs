import { component, defineMarkdocConfig } from '@astrojs/markdoc/config';

export default defineMarkdocConfig({
  tags: {
    checklist: {
      render: component('./src/components/ChecklistBoard.astro'),
      attributes: {
        title: { type: String, required: true },
        description: { type: String, required: true },
        items: { type: Array, required: true },
      },
    },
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
