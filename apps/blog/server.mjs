import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FieldValue, Firestore } from '@google-cloud/firestore';
import { saveAnalyticsPayload, validateAnalyticsPayload } from './analytics.mjs';
import { compressedTypes, resolveEncoding } from './compression.mjs';

const root = fileURLToPath(new URL('./dist/client/', import.meta.url));
const immutableAssetsRoot = `${join(root, '_assets')}${sep}`;
const port = Number(process.env.PORT || 8080);
const subscriberTypes = new Set([
  'software-developer',
  'tech-executive',
  'tech-investor',
  'public-market-investor',
  'friend',
  'other',
]);
const subscriberTypeLabels = {
  'software-developer': 'Software developer',
  'tech-executive': 'Tech executive',
  'tech-investor': 'Tech investor',
  'public-market-investor': 'Public market investor',
  friend: 'Friend',
  other: 'Other',
};
let firestore;
let astroHandlerPromise;
const analyticsRateLimits = new Map();
const mimeTypes = new Map([
  ['.css', 'text/css; charset=utf-8'],
  ['.html', 'text/html; charset=utf-8'],
  ['.ico', 'image/x-icon'],
  ['.jpeg', 'image/jpeg'],
  ['.jpg', 'image/jpeg'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.map', 'application/json; charset=utf-8'],
  ['.png', 'image/png'],
  ['.svg', 'image/svg+xml'],
  ['.txt', 'text/plain; charset=utf-8'],
  ['.webmanifest', 'application/manifest+json'],
  ['.webp', 'image/webp'],
  ['.woff', 'font/woff'],
  ['.woff2', 'font/woff2'],
  ['.xml', 'application/xml; charset=utf-8'],
]);

function getFirestore() {
  firestore ??= new Firestore({
    projectId:
      process.env.GOOGLE_CLOUD_PROJECT ||
      process.env.GCLOUD_PROJECT ||
      'gclarkus-blog',
  });
  return firestore;
}

function sendJson(response, statusCode, payload) {
  response.statusCode = statusCode;
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.end(JSON.stringify(payload));
}

async function readJson(request, maxBytes = 8_192) {
  const chunks = [];
  let size = 0;

  for await (const chunk of request) {
    size += chunk.length;
    if (size > maxBytes) throw new Error('PAYLOAD_TOO_LARGE');
    chunks.push(chunk);
  }

  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function isSameOriginRequest(request) {
  const origin = request.headers.origin;
  if (!origin) return true;
  try {
    const forwardedHost = request.headers['x-forwarded-host'];
    const requestHost =
      (Array.isArray(forwardedHost) ? forwardedHost[0] : forwardedHost) ||
      request.headers.host;
    return new URL(origin).host === requestHost;
  } catch {
    return false;
  }
}

function analyticsRateLimitKey(request) {
  const forwarded = request.headers['x-forwarded-for'];
  const address =
    (Array.isArray(forwarded) ? forwarded[0] : forwarded?.split(',')[0]) ||
    request.socket.remoteAddress ||
    'unknown';
  return createHash('sha256').update(address).digest('hex').slice(0, 20);
}

function isAnalyticsRateLimited(request, eventCount) {
  const now = Date.now();
  const key = analyticsRateLimitKey(request);
  const current = analyticsRateLimits.get(key);
  const record =
    !current || now - current.startedAt > 60_000
      ? { startedAt: now, events: 0 }
      : current;
  record.events += eventCount;
  analyticsRateLimits.set(key, record);

  if (analyticsRateLimits.size > 2_000) {
    for (const [storedKey, stored] of analyticsRateLimits) {
      if (now - stored.startedAt > 60_000) analyticsRateLimits.delete(storedKey);
    }
  }

  return record.events > 240;
}

export function validateSubscriber(payload) {
  const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
  const subscriberType =
    typeof payload.subscriberType === 'string' ? payload.subscriberType : '';
  const otherDescription =
    typeof payload.otherDescription === 'string' ? payload.otherDescription.trim() : '';
  const website = typeof payload.website === 'string' ? payload.website.trim() : '';

  if (
    !email ||
    email.length > 320 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    !subscriberTypes.has(subscriberType) ||
    otherDescription.length > 120 ||
    (subscriberType === 'other' && !otherDescription)
  ) {
    return null;
  }

  return { email, subscriberType, otherDescription, website };
}

async function saveSubscriber(subscriber) {
  const documentId = createHash('sha256').update(subscriber.email).digest('hex');
  const document = getFirestore().collection('subscribers').doc(documentId);

  await getFirestore().runTransaction(async (transaction) => {
    const existing = await transaction.get(document);
    const timestamp = FieldValue.serverTimestamp();
    const data = {
      email: subscriber.email,
      subscriberType: subscriber.subscriberType,
      subscriberTypeLabel: subscriberTypeLabels[subscriber.subscriberType],
      otherDescription:
        subscriber.subscriberType === 'other' ? subscriber.otherDescription : null,
      source: 'gclark.us',
      deliveryProvider: 'Buttondown',
      updatedAt: timestamp,
    };

    if (!existing.exists) data.createdAt = timestamp;
    transaction.set(document, data, { merge: true });
  });
}

async function handleSubscriberRequest(request, response) {
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST');
    sendJson(response, 405, { error: 'Method not allowed.' });
    return;
  }

  if (!request.headers['content-type']?.startsWith('application/json')) {
    sendJson(response, 415, { error: 'Expected JSON.' });
    return;
  }

  try {
    const subscriber = validateSubscriber(await readJson(request));
    if (!subscriber) {
      sendJson(response, 400, { error: 'Check the submitted details.' });
      return;
    }

    // Quietly accept bot-trap submissions without writing them.
    if (subscriber.website) {
      sendJson(response, 200, { ok: true });
      return;
    }

    await saveSubscriber(subscriber);
    sendJson(response, 201, { ok: true });
  } catch (error) {
    if (
      error instanceof SyntaxError ||
      (error instanceof Error && error.message === 'PAYLOAD_TOO_LARGE')
    ) {
      sendJson(response, 400, { error: 'Check the submitted details.' });
      return;
    }

    console.error('Subscriber profile write failed.', error);
    sendJson(response, 503, { error: 'Subscriber profile could not be saved.' });
  }
}

async function handleAnalyticsRequest(request, response) {
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST');
    sendJson(response, 405, { error: 'Method not allowed.' });
    return;
  }

  if (
    !isSameOriginRequest(request) ||
    !request.headers['content-type']?.startsWith('application/json')
  ) {
    sendJson(response, 400, { error: 'Invalid analytics request.' });
    return;
  }

  const userAgent = request.headers['user-agent'] || '';
  if (/bot|crawler|spider|slurp|headless/i.test(userAgent)) {
    sendJson(response, 202, { accepted: 0 });
    return;
  }

  try {
    const analytics = validateAnalyticsPayload(await readJson(request, 65_536));
    if (!analytics) {
      sendJson(response, 400, { error: 'Invalid analytics request.' });
      return;
    }

    if (isAnalyticsRateLimited(request, analytics.events.length)) {
      sendJson(response, 429, { error: 'Rate limit exceeded.' });
      return;
    }

    const accepted = await saveAnalyticsPayload(getFirestore(), analytics);
    sendJson(response, 202, { accepted });
  } catch (error) {
    if (
      error instanceof SyntaxError ||
      (error instanceof Error && error.message === 'PAYLOAD_TOO_LARGE')
    ) {
      sendJson(response, 400, { error: 'Invalid analytics request.' });
      return;
    }

    console.error('Analytics write failed.', error);
    sendJson(response, 503, { error: 'Analytics could not be saved.' });
  }
}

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

  return null;
}

async function getAstroHandler() {
  astroHandlerPromise ??= import('./dist/server/entry.mjs').then((module) => {
    if (typeof module.handler !== 'function') {
      throw new Error('The Astro middleware handler is missing.');
    }
    return module.handler;
  });
  return astroHandlerPromise;
}

export function createBlogServer() {
  return createServer(async (request, response) => {
    const url = new URL(request.url || '/', 'http://localhost');

    if (url.pathname === '/api/subscribers') {
      await handleSubscriberRequest(request, response);
      return;
    }

    if (url.pathname === '/api/analytics') {
      await handleAnalyticsRequest(request, response);
      return;
    }

    const file = await resolveFile(url.pathname);
    if (file) {
      response.statusCode = 200;
      response.setHeader(
        'Cache-Control',
        file.startsWith(immutableAssetsRoot)
          ? 'public, max-age=31536000, immutable'
          : 'public, max-age=0, must-revalidate',
      );
      response.setHeader('Content-Type', mimeTypes.get(extname(file)) || 'application/octet-stream');
      response.setHeader('X-Content-Type-Options', 'nosniff');
      let body = file;
      if (file.startsWith(immutableAssetsRoot) && compressedTypes.has(extname(file))) {
        response.setHeader('Vary', 'Accept-Encoding');
        const encoded = await resolveEncoding(file, request.headers['accept-encoding']);
        if (encoded.encoding) response.setHeader('Content-Encoding', encoded.encoding);
        body = encoded.file;
      }
      createReadStream(body).pipe(response);
      return;
    }

    try {
      const handler = await getAstroHandler();
      await handler(request, response, (error) => {
        if (response.writableEnded) return;
        if (error) console.error('Astro request handling failed.', error);
        sendJson(response, 500, { error: 'The site could not serve this request.' });
      });
    } catch (error) {
      console.error('Astro request handling failed.', error);
      if (!response.writableEnded) {
        sendJson(response, 500, { error: 'The site could not serve this request.' });
      }
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  createBlogServer().listen(port, '0.0.0.0', () => {
    console.log(`gclark.us blog listening on ${port}`);
  });
}
