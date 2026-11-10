import { createClient } from '@sanity/client';

const { PUBLIC_SANITY_PILOT_PROJECT_ID: projectId, PUBLIC_SANITY_PILOT_DATASET: dataset, SANITY_PILOT_WRITE_TOKEN: token } = process.env;
if (!projectId || !dataset || !token) throw new Error('Missing pilot project, dataset or write token in .env.local.');
const client = createClient({ projectId, dataset, token, apiVersion: '2026-10-01', useCdn: false });
const text = (key, value) => ({
  _type: 'block', _key: key, style: 'normal', markDefs: [],
  children: [{ _type: 'span', _key: key + '-text', marks: [], text: value }],
});
const video = {
  _id: 'gclarkus-pilot-video',
  _type: 'post',
  title: 'Pilot: video dispatch',
  slug: { _type: 'slug', current: 'pilot-video' },
  description: 'A representative video post for testing an update to a published article.',
  videoUrl: 'https://www.loom.com/share/744828b3de034b2baaab2b3cef4be8ac',
  publishedOn: '2026-10-01T12:00:00Z',
  tags: ['Pilot'],
  body: [text('video-intro', 'This is the published baseline. Draft edits should never change this reader view.')],
};
const checklist = {
  _id: 'drafts.gclarkus-pilot-checklist',
  _type: 'post',
  title: 'Pilot: release checklist',
  slug: { _type: 'slug', current: 'pilot-checklist' },
  description: 'A draft with an image and an interactive checklist rendered by the Astro blog.',
  publishedOn: '2026-10-01T12:00:00Z',
  tags: ['Pilot'],
  body: [
    text('check-intro', 'This pilot post starts as a private draft.'),
    { _type: 'externalImage', _key: 'cover', url: 'https://gclark.us/social-card.jpg', alt: 'Griffin Clark’s site social card' },
    {
      _type: 'checklist', _key: 'release', title: 'Before publishing',
      description: 'Make sure the draft is private and the reader view is stable.',
      items: ['Review the desktop preview', 'Review the mobile preview', 'Publish deliberately'],
    },
  ],
};
const publishedChecklist = await client.withConfig({ perspective: 'published', token: undefined })
  .fetch('*[_id == "gclarkus-pilot-checklist"][0]._id');
const transaction = client.transaction().createIfNotExists(video);
if (!publishedChecklist) transaction.createIfNotExists(checklist);
await transaction.commit({ visibility: 'sync' });
console.log('Pilot fixtures ready: pilot-video and pilot-checklist.');
