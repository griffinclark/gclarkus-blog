import { createHash } from 'node:crypto';

const ACCESS_TOKEN_COOKIE = 'keystatic-gh-access-token';
const AUTH_CACHE_TTL_MS = 5 * 60 * 1000;
const FAILURE_CACHE_TTL_MS = 30 * 1000;
const authorizedLogin =
  import.meta.env.CMS_ANALYTICS_GITHUB_LOGIN ||
  process.env.CMS_ANALYTICS_GITHUB_LOGIN ||
  'griffinclark';

type AuthCacheEntry = {
  allowed: boolean;
  expiresAt: number;
};

const authCache = new Map<string, AuthCacheEntry>();

function readCookie(request: Request, name: string) {
  const cookieHeader = request.headers.get('cookie') || '';
  for (const part of cookieHeader.split(';')) {
    const separator = part.indexOf('=');
    if (separator === -1) continue;
    const key = part.slice(0, separator).trim();
    if (key !== name) continue;
    try {
      return decodeURIComponent(part.slice(separator + 1).trim());
    } catch {
      return '';
    }
  }
  return '';
}

export function getCMSAccessToken(request: Request) {
  const accessToken = readCookie(request, ACCESS_TOKEN_COOKIE);
  return accessToken && accessToken.length <= 512 ? accessToken : '';
}

export async function hasCMSAnalyticsAccess(request: Request) {
  const accessToken = getCMSAccessToken(request);
  if (!accessToken) return false;

  const cacheKey = createHash('sha256').update(accessToken).digest('hex');
  const cached = authCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.allowed;

  let allowed = false;
  try {
    const response = await fetch('https://api.github.com/user', {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${accessToken}`,
        'User-Agent': 'gclarkus-cms-analytics',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      signal: AbortSignal.timeout(5_000),
    });
    if (response.ok) {
      const user = await response.json() as { login?: string };
      allowed = user.login?.toLowerCase() === authorizedLogin.toLowerCase();
    }
  } catch {
    allowed = false;
  }

  authCache.set(cacheKey, {
    allowed,
    expiresAt: Date.now() + (allowed ? AUTH_CACHE_TTL_MS : FAILURE_CACHE_TTL_MS),
  });
  return allowed;
}
