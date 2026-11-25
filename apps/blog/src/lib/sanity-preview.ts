import { createHmac, timingSafeEqual } from 'node:crypto';
import type { AstroCookies } from 'astro';

export const previewCookie = 'gclarkus_sanity_preview';
export const previewMaxAge = 30 * 60;

function sign(expiry: string) {
  const token = process.env.SANITY_READ_TOKEN;
  if (!token) throw new Error('Preview authentication is unavailable.');
  return createHmac('sha256', token).update('gclarkus-sanity-preview:' + expiry).digest('hex');
}

export function issuePreviewCookie() {
  const expiry = String(Math.floor(Date.now() / 1000) + previewMaxAge);
  return expiry + '.' + sign(expiry);
}

export function hasPreviewCookie(cookies: AstroCookies) {
  const value = cookies.get(previewCookie)?.value;
  if (!process.env.SANITY_READ_TOKEN || !value || !/^\d{10}\.[a-f0-9]{64}$/.test(value)) return false;
  const [expiry, signature] = value.split('.');
  return Number(expiry) > Date.now() / 1000 &&
    timingSafeEqual(Buffer.from(signature, 'hex'), Buffer.from(sign(expiry), 'hex'));
}

export const previewHeaders = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow',
};
