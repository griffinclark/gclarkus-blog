import { fileURLToPath } from 'node:url';
import node from '@astrojs/node';
import react from '@astrojs/react';
import sanity from '@sanity/astro';
import { defineConfig } from 'astro/config';
import { loadEnv } from 'vite';

const env = loadEnv(process.env.NODE_ENV ?? 'development', process.cwd(), '');
const blog = fileURLToPath(new URL('../../apps/blog/src/', import.meta.url));
const repo = fileURLToPath(new URL('../..', import.meta.url));
const projectId = env.PUBLIC_SANITY_PILOT_PROJECT_ID;
if (!projectId) throw new Error('Set PUBLIC_SANITY_PILOT_PROJECT_ID in .env.local.');

export default defineConfig({
  site: 'http://localhost:3333',
  output: 'server',
  publicDir: '../../apps/blog/public',
  server: { host: 'localhost', port: 3333 },
  adapter: node({ mode: 'standalone' }),
  integrations: [
    sanity({
      projectId,
      dataset: env.PUBLIC_SANITY_PILOT_DATASET || 'production',
      apiVersion: '2026-10-01',
      useCdn: false,
      studioBasePath: '/studio',
      stega: { studioUrl: '/studio' },
    }),
    react(),
  ],
  vite: {
    // The preview island imports these CommonJS subpaths from ESM chunks.
    optimizeDeps: {
      include: [
        'react/compiler-runtime',
        ...['groupBy', 'isObject', 'keyBy', 'partition', 'sortedIndex'].map(name => 'lodash/' + name + '.js'),
      ],
    },
    resolve: {
      alias: {
        '@blog': blog,
        '@components': blog + 'components',
        '@lib': blog + 'lib',
        '@layouts': blog + 'layouts',
      },
    },
    server: { fs: { allow: [repo] } },
  },
});
