import { component, defineMarkdocConfig } from '@astrojs/markdoc/config';
import { postDocument } from './src/lib/post-headings.ts';

export default defineMarkdocConfig({
  nodes: { document: postDocument },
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
