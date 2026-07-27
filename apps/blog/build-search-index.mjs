import { readdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { spawn } from 'node:child_process';

const siteDirectory = 'dist';
const postsDirectory = join(siteDirectory, 'posts');

async function findPostPage(directory) {
  let entries;

  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (error?.code === 'ENOENT') return null;
    throw error;
  }

  for (const entry of entries) {
    const path = join(directory, entry.name);

    if (entry.isDirectory()) {
      const page = await findPostPage(path);
      if (page) return page;
    } else if (entry.name === 'index.html' && dirname(path) !== postsDirectory) {
      return path;
    }
  }

  return null;
}

if (!(await findPostPage(postsDirectory))) {
  console.log('No published blog posts found; skipping the search index.');
  process.exit(0);
}

const pagefind = spawn(
  process.platform === 'win32' ? 'pagefind.cmd' : 'pagefind',
  [
    '--site',
    siteDirectory,
    '--glob',
    'posts/**/index.html',
    '--root-selector',
    '[data-pagefind-body]',
  ],
  { stdio: 'inherit' },
);

pagefind.on('error', (error) => {
  console.error('Unable to start Pagefind:', error);
  process.exit(1);
});

pagefind.on('exit', (code, signal) => {
  if (signal) {
    console.error(`Pagefind stopped after receiving ${signal}.`);
    process.exit(1);
  }

  process.exit(code ?? 1);
});
