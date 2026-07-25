import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('./dist/', import.meta.url));
const immutableAssetsRoot = `${join(root, '_assets')}${sep}`;
const port = Number(process.env.PORT || 8080);
const mimeTypes = new Map([
  ['.css', 'text/css; charset=utf-8'],
  ['.html', 'text/html; charset=utf-8'],
  ['.ico', 'image/x-icon'],
  ['.jpeg', 'image/jpeg'],
  ['.jpg', 'image/jpeg'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.map', 'application/json; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.txt', 'text/plain; charset=utf-8'],
  ['.webmanifest', 'application/manifest+json'],
  ['.woff', 'font/woff'],
  ['.woff2', 'font/woff2'],
  ['.xml', 'application/xml; charset=utf-8'],
]);

function safePath(pathname) {
  const decoded = decodeURIComponent(pathname);
  const normalized = normalize(decoded).replace(/^(\.\.(\/|\\|$))+/, '');
  return join(root, normalized);
}

async function resolveFile(pathname) {
  const candidates = pathname.endsWith('/')
    ? [`${pathname}index.html`]
    : [pathname, `${pathname}/index.html`];

  for (const candidate of candidates) {
    const file = safePath(candidate);
    try {
      if ((await stat(file)).isFile()) return file;
    } catch {
      // Try the next candidate.
    }
  }

  return join(root, '404.html');
}

createServer(async (request, response) => {
  const url = new URL(request.url || '/', 'http://localhost');
  const file = await resolveFile(url.pathname);
  const isNotFound = file.endsWith('/404.html') && url.pathname !== '/404.html';

  response.statusCode = isNotFound ? 404 : 200;
  response.setHeader(
    'Cache-Control',
    file.startsWith(immutableAssetsRoot)
      ? 'public, max-age=31536000, immutable'
      : 'public, max-age=0, must-revalidate',
  );
  response.setHeader('Content-Type', mimeTypes.get(extname(file)) || 'application/octet-stream');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  createReadStream(file).pipe(response);
}).listen(port, '0.0.0.0', () => {
  console.log(`gclark.us blog listening on ${port}`);
});
