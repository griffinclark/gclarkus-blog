// @ts-check
import markdoc from '@astrojs/markdoc';
import node from '@astrojs/node';
import react from '@astrojs/react';
import keystatic from '@keystatic/astro';
import { defineConfig } from 'astro/config';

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
  integrations: [react(), markdoc(), keystatic()],
});
