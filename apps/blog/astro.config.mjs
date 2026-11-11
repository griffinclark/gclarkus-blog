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
