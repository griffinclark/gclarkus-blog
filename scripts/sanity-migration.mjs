import { deepStrictEqual } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createClient } from '@sanity/client';
import matter from 'gray-matter';
import { normalizePostTitle } from '../shared/post-title.ts';
import { toPortableText } from './markdoc-to-portable-text.mjs';

const [command, directory] = process.argv.slice(2);
if (!directory || !['capture', 'prepare', 'import', 'verify'].includes(command)) {
  throw new Error('Usage: node scripts/sanity-migration.mjs capture|prepare|import|verify <private snapshot directory>');
}
const path = name => resolve(directory, name);
const readJson = async name => JSON.parse(await readFile(path(name), 'utf8'));
const writeJson = (name, data) => writeFile(path(name), JSON.stringify(data, null, 2) + '\n', { mode: 0o600 });
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const sha256 = data => createHash('sha256').update(data).digest('hex');
const redirected = new Set(['what-s-a-product-team']);
const docsQuery = '*[_type in ["post","aboutPage"] && !(_id in path("versions.**"))]';

function decode(value) {
  if (!value) return undefined;
  if ('arrayValue' in value) return (value.arrayValue.values ?? []).map(decode);
  if ('integerValue' in value) return Number(value.integerValue);
  return Object.values(value)[0];
}

async function capture() {
  const token = execFileSync('gcloud', ['auth', 'print-access-token'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const base = 'https://firestore.googleapis.com/v1/projects/gclarkus-blog/databases/(default)/documents/';
  for (const collection of ['live_blog_posts', 'live_blog_images']) {
    const docs = [];
    let cursor;
    do {
      const url = new URL(base + collection);
      url.searchParams.set('pageSize', '100');
      if (cursor) url.searchParams.set('pageToken', cursor);
      const response = await fetch(url, { headers: { authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw new Error(collection + ' snapshot failed: HTTP ' + response.status);
      const result = await response.json();
      docs.push(...(result.documents ?? []));
      cursor = result.nextPageToken;
    } while (cursor);
    await writeJson(collection + '.json', docs);
  }
}

function getVersion(record, source, imageUrl) {
  const title = normalizePostTitle(record.title ?? '');
  const publishedOn = new Date(record.publishedOn);
  if (!title || !Number.isFinite(publishedOn.getTime()) || typeof record.description !== 'string' || typeof record.body !== 'string') {
    throw new Error('Invalid source post: ' + source);
  }
  return {
    title, description: record.description, publishedOn: publishedOn.toISOString(),
    tags: record.tags ?? [],
    ...(record.video ? { videoUrl: record.video } : {}),
    ...(record.cover ? { legacyCover: imageUrl(record.cover) } : {}),
    body: toPortableText(record.body, { title, imageUrl }),
  };
}

function postDoc(id, slug, fields) {
  return { _id: id, _type: 'post', slug: { _type: 'slug', current: slug }, ...fields };
}

async function prepare() {
  const rows = (await readJson('live_blog_posts.json')).map(row =>
    Object.fromEntries(Object.entries(row.fields ?? {}).map(([field, value]) => [field, decode(value)])));
  const imageRows = (await readJson('live_blog_images.json')).map(row =>
    Object.fromEntries(Object.entries(row.fields ?? {}).map(([field, value]) => [field, decode(value)])));
  const imagePaths = new Map(imageRows.map(image => [image.path,
    '/api/content-images' + image.path.split('/').map(encodeURIComponent).join('/') + '?v=' + image.commit]));
  const overlay = new Map(rows.map(row => [row.id, row]));
  const gitSource = new Map();
  const postsDir = 'apps/blog/src/content/posts';
  for (const name of await readdir(postsDir)) {
    if (!/\.(?:md|mdoc)$/.test(name)) continue;
    const file = postsDir + '/' + name;
    const { data, content } = matter(await readFile(file, 'utf8'));
    gitSource.set(name.replace(/\.[^.]+$/, ''), { ...data, body: content, file });
  }

  const documents = [];
  const inventory = [];
  const slugs = new Set([...gitSource.keys(), ...overlay.keys()]);
  for (const slug of [...slugs].sort()) {
    if (!/^[a-z0-9][a-z0-9-]{0,158}$/.test(slug)) throw new Error('Unsupported slug: ' + slug);
    const saved = gitSource.get(slug);
    const live = overlay.get(slug);
    if (redirected.has(slug) || live?.deleted) {
      inventory.push({ slug, status: redirected.has(slug) ? 'redirect' : 'deleted' });
      continue;
    }
    const publicSource = live ?? saved;
    const id = 'post-' + slug;
    const liveImage = url => {
      const replacement = imagePaths.get(url);
      return replacement && live?.html?.includes(replacement) ? replacement : url;
    };
    const publicVersion = getVersion(publicSource, slug, liveImage);
    const nowPublished = publicSource.draft !== true;
    if (nowPublished && new Date(publicVersion.publishedOn) > new Date()) {
      throw new Error('Scheduled post needs its Sanity release verified before import: ' + slug);
    }
    if (nowPublished) {
      documents.push(postDoc(id, slug, publicVersion));
      inventory.push({ slug, status: 'published', source: live ? 'overlay' : 'git', bodyHash: sha256(JSON.stringify(publicVersion.body)) });
    }

    let newerGit = false;
    if (saved && live?.commit) {
      const lastSaved = git('log', '-1', '--format=%H', 'HEAD', '--', saved.file);
      try {
        git('merge-base', '--is-ancestor', lastSaved, live.commit);
      } catch (error) {
        if (error.status !== 1) throw error;
        newerGit = true;
      }
    }
    const savedVersion = newerGit ? getVersion(saved, slug, url => url) : null;
    let differs = false;
    if (savedVersion) {
      const visibleGit = getVersion(saved, slug, liveImage);
      try { deepStrictEqual(visibleGit, publicVersion); } catch { differs = true; }
    }
    if (!nowPublished || differs) {
      const draft = differs ? savedVersion : publicVersion;
      documents.push(postDoc('drafts.' + id, slug, draft));
      inventory.push({ slug, status: 'draft', source: differs ? 'git' : live ? 'overlay' : 'git', bodyHash: sha256(JSON.stringify(draft.body)) });
    }
  }

  const about = matter(await readFile('apps/blog/src/content/pages/about.mdoc', 'utf8'));
  documents.push({
    _id: 'about', _type: 'aboutPage', title: about.data.title, description: about.data.description,
    portraitAlt: about.data.portraitAlt, body: toPortableText(about.content),
  });
  inventory.push({ slug: 'about', status: 'published-page', source: 'git' });
  await writeJson('documents.json', documents);
  await writeJson('inventory.json', { sourceCommit: git('rev-parse', 'HEAD'), inventory, imagePaths: [...imagePaths] });
  console.log(inventory.map(({ slug, status, source }) => ({ slug, status, source })));
}

function clientFor(token) {
  const projectId = process.env.SANITY_MIGRATION_PROJECT_ID;
  const dataset = process.env.SANITY_MIGRATION_DATASET;
  if (!projectId || !dataset || !token) throw new Error('Set the migration project, dataset and token.');
  return createClient({ projectId, dataset, token, apiVersion: '2026-10-01', useCdn: false, perspective: 'raw' });
}

function withoutMetadata(document) {
  const { _createdAt, _updatedAt, _rev, ...data } = document;
  return data;
}

async function verify(client, expected) {
  const actual = await client.fetch(docsQuery);
  const sort = items => items.map(withoutMetadata).sort((a, b) => a._id.localeCompare(b._id));
  try {
    deepStrictEqual(sort(actual), sort(expected));
  } catch {
    throw new Error('Sanity document parity failed. Compare the private snapshots before retrying.');
  }
  const visible = await client.withConfig({ perspective: 'published' }).fetch(docsQuery + '._id');
  const publicIds = expected.filter(doc => !doc._id.startsWith('drafts.')).map(doc => doc._id).sort();
  deepStrictEqual(visible.sort(), publicIds);
  console.log('Verified ' + publicIds.length + ' published documents and ' + (actual.length - publicIds.length) + ' drafts.');
}

if (command === 'capture') await capture();
if (command === 'prepare') await prepare();
if (command === 'import' || command === 'verify') {
  const expected = await readJson('documents.json');
  const client = clientFor(command === 'import' ? process.env.SANITY_MIGRATION_WRITE_TOKEN : process.env.SANITY_MIGRATION_READ_TOKEN);
  if (command === 'import') {
    const existing = await client.fetch(docsQuery);
    if (existing.length === 0) {
      const transaction = client.transaction();
      for (const doc of expected) transaction.create(doc);
      await transaction.commit({ visibility: 'sync' });
    }
  }
  await verify(client, expected);
}
