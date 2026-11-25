import { createServer, request as sendRequest } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { Firestore } from '@google-cloud/firestore';
import { urlSearchParamPreviewPathname, urlSearchParamPreviewSecret } from '@sanity/preview-url-secret';

const snapshot = process.argv[2];
if (!snapshot || !/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST ?? '')) {
  throw new Error('Provide a private snapshot and a loopback FIRESTORE_EMULATOR_HOST.');
}
const data = JSON.parse(await readFile(resolve(snapshot, 'documents.json'), 'utf8'));
const images = JSON.parse(await readFile(resolve(snapshot, 'live_blog_images.json'), 'utf8'));
process.env.GOOGLE_CLOUD_PROJECT = 'demo-gclarkus-migration';
process.env.SANITY_PROJECT_ID = 'rehearsal';
process.env.SANITY_DATASET = 'rehearsal';
process.env.SANITY_READ_TOKEN = 'local-rehearsal-reader';
process.env.SANITY_TEST_API_HOST = 'http://127.0.0.1:4434';

const firestore = new Firestore({ projectId: process.env.GOOGLE_CLOUD_PROJECT });
for (const { fields } of images) {
  const path = fields.path.stringValue;
  const commit = fields.commit.stringValue;
  const size = Number(fields.size.integerValue);
  const chunks = Number(fields.chunks.integerValue);
  const url = 'https://gclark.us/api/content-images' + path.split('/').map(encodeURIComponent).join('/') + '?v=' + commit;
  const response = await fetch(url, { signal: AbortSignal.timeout(12000) });
  if (!response.ok) throw new Error('Cannot capture legacy image ' + path);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length !== size) throw new Error('Legacy image size changed: ' + path);
  const id = createHash('sha256').update(path).digest('hex');
  const image = firestore.collection('live_blog_images').doc(id);
  const batch = firestore.batch();
  batch.set(image, { path, commit, size, chunks, contentType: fields.contentType.stringValue });
  for (let i = 0; i < chunks; i++) {
    batch.set(image.collection('chunks').doc(String(i).padStart(4, '0')), {
      bytes: bytes.subarray(i * 700 * 1024, (i + 1) * 700 * 1024),
    });
  }
  await batch.commit();
}
await firestore.terminate();

const publicDocs = data.filter(doc => !doc._id.startsWith('drafts.'));
const draftDocs = new Map(publicDocs.map(doc => [doc._id, doc]));
for (const doc of data.filter(doc => doc._id.startsWith('drafts.'))) {
  const id = doc._id.slice('drafts.'.length);
  draftDocs.set(id, { ...doc, _id: id });
}

createServer((request, response) => {
  if (request.headers.authorization !== 'Bearer local-rehearsal-reader') {
    response.writeHead(401).end();
    return;
  }
  const url = new URL(request.url, 'http://127.0.0.1:4434');
  const query = url.searchParams.get('query') ?? '';
  const perspective = url.searchParams.get('perspective');
  const docs = perspective === 'drafts' ? [...draftDocs.values()] : publicDocs;
  const slug = JSON.parse(url.searchParams.get('$slug') ?? 'null');
  const secret = JSON.parse(url.searchParams.get('$secret') ?? 'null');
  let result;
  if (query.includes('"private":') && query.includes('"public":')) {
    result = { public: null, private: secret === 'local-preview-test'
      ? { _id: 'test-secret', _updatedAt: new Date().toISOString(), secret, studioUrl: 'http://127.0.0.1:4435/studio' }
      : null };
  } else if (query.includes('_id == "about"')) {
    result = docs.find(doc => doc._id === 'about') ?? null;
  } else if (query.includes('_type == "post"')) {
    const matches = docs.filter(doc => doc._type === 'post').map(doc => ({ ...doc, slug: doc.slug.current }));
    result = slug ? matches.find(doc => doc.slug === slug) ?? null : matches;
  } else {
    response.writeHead(400).end();
    return;
  }
  response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ result }));
}).listen(4434, '127.0.0.1');

const { createBlogServer } = await import('../apps/blog/server.mjs');
createBlogServer().listen(4436, '127.0.0.1');

createServer((req, res) => {
  if (req.method === 'POST' && req.url === '/test-buttondown') {
    let form = '';
    req.setEncoding('utf8');
    req.on('data', chunk => { form += chunk; });
    req.on('end', () => {
      const email = new URLSearchParams(form).get('email');
      res.writeHead(email?.endsWith('@example.test') ? 201 : 400, { 'Content-Type': 'application/json' }).end('{}');
    });
    return;
  }
  const upstream = sendRequest({
    host: '127.0.0.1', port: 4436, path: req.url, method: req.method, headers: req.headers,
  }, upstreamResponse => {
    if (req.url !== '/subscribe/' || upstreamResponse.statusCode !== 200) {
      res.writeHead(upstreamResponse.statusCode, upstreamResponse.headers);
      upstreamResponse.pipe(res);
      return;
    }
    let html = '';
    upstreamResponse.setEncoding('utf8');
    upstreamResponse.on('data', chunk => { html += chunk; });
    upstreamResponse.on('end', () => {
      const headers = { ...upstreamResponse.headers };
      delete headers['content-length'];
      res.writeHead(200, headers).end(html.replaceAll(
        'https://buttondown.com/api/emails/embed-subscribe/gclarkus', '/test-buttondown',
      ));
    });
  });
  upstream.on('error', () => res.writeHead(502).end());
  req.pipe(upstream);
}).listen(4433, '127.0.0.1', () => {
  const preview = new URL('http://127.0.0.1:4433/api/preview/enable');
  preview.searchParams.set(urlSearchParamPreviewSecret, 'local-preview-test');
  preview.searchParams.set(urlSearchParamPreviewPathname, '/preview/about/');
  console.log('Astro rehearsal: http://127.0.0.1:4433');
  console.log('Local preview session: ' + preview.href);
});
