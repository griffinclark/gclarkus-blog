// @ts-check
import markdoc from '@astrojs/markdoc';
import node from '@astrojs/node';
import react from '@astrojs/react';
import keystatic from '@keystatic/astro';
import sanity from '@sanity/astro';
import { defineConfig } from 'astro/config';

const projectId = process.env.PUBLIC_SANITY_PROJECT_ID;
const dataset = process.env.PUBLIC_SANITY_DATASET;
if (projectId && !dataset) throw new Error('Set PUBLIC_SANITY_DATASET to enable Sanity Studio.');

export default defineConfig({
  site: 'https://cms.gclark.us',
  output: 'server',
  adapter: node({ mode: 'standalone' }),
  security: {
    allowedDomains: [
      {
        protocol: 'https',
        hostname: 'cms.gclark.us',
      },
    ],
  },
  integrations: [
    react(), markdoc(), keystatic(),
    ...(projectId && dataset ? [sanity({ projectId, dataset, studioBasePath: '/studio' })] : []),
  ],
});
