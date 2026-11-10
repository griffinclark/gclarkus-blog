import { createHmac, timingSafeEqual } from 'node:crypto';
import type { AstroCookies } from 'astro';
import { sanityClient } from 'sanity:client';

export const previewCookie = 'gclarkus_pilot_preview';
export const previewMaxAge = 30 * 60;
const token = import.meta.env.SANITY_PILOT_READ_TOKEN;

function signature(expiry: string) {
  return createHmac('sha256', token).update('gclarkus-pilot:' + expiry).digest('hex');
}

export function issuePreviewCookie() {
  const expiry = String(Math.floor(Date.now() / 1000) + previewMaxAge);
  return expiry + '.' + signature(expiry);
}

export function hasPreviewCookie(cookies: AstroCookies) {
  const value = cookies.get(previewCookie)?.value;
  if (!token || !value || !/^\d{10}\.[a-f0-9]{64}$/.test(value)) return false;
  const [expiry, hash] = value.split('.');
  return Number(expiry) > Date.now() / 1000 &&
    timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(signature(expiry), 'hex'));
}

export function draftClient() {
  if (!token) return null;
  return sanityClient.withConfig({ token, perspective: 'drafts', useCdn: false });
}
