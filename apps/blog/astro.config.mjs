// @ts-check
import markdoc from '@astrojs/markdoc';
import node from '@astrojs/node';
import react from '@astrojs/react';
import sitemap from '@astrojs/sitemap';
import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://gclark.us',
  output: 'server',
  adapter: node({ mode: 'middleware' }),
  security: {
    allowedDomains: [
      ...[
        'gclark.us',
        'gclarkus-blog-isqd3s5d7q-uw.a.run.app',
        'sanity-candidate---gclarkus-blog-isqd3s5d7q-uw.a.run.app',
      ].map(hostname => ({ protocol: 'https', hostname })),
      { hostname: '127.0.0.1' },
      { hostname: 'localhost' },
    ],
  },
  integrations: [
    markdoc(),
    react(),
    sitemap(),
  ],
  prefetch: {
    prefetchAll: true,
    defaultStrategy: 'viewport',
  },
  vite: {
    optimizeDeps: {
      include: [
        'react/compiler-runtime',
        ...['groupBy', 'isObject', 'keyBy', 'partition', 'sortedIndex'].map(name => 'lodash/' + name + '.js'),
      ],
    },
  },
  build: {
    assets: '_assets',
  },
});
