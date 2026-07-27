export type ChecklistDefinition = {
  title: string;
  description: string;
  items: string[];
};

function cleanText(value: unknown) {
  return typeof value === 'string' ? value.trim() : '';
}

export function normalizeChecklistDefinition(value: unknown): ChecklistDefinition | null {
  if (!value || typeof value !== 'object') return null;

  const candidate = value as Record<string, unknown>;
  const title = cleanText(candidate.title);
  const description = cleanText(candidate.description);
  const items = Array.isArray(candidate.items)
    ? candidate.items.map(cleanText).filter(Boolean)
    : [];

  if (!title || !description || items.length === 0) return null;
  return { title, description, items };
}

function escapeHtml(value: string) {
  return value.replace(
    /[&<>"']/g,
    (character) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[character] || character,
  );
}

function checklistId(checklist: ChecklistDefinition) {
  const source = `${checklist.title}\u0000${checklist.description}\u0000${checklist.items.join('\u0000')}`;
  let hash = 2166136261;

  for (let index = 0; index < source.length; index += 1) {
    hash ^= source.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }

  return `checklist-${(hash >>> 0).toString(36)}`;
}

export function renderChecklistBoardHtml(value: ChecklistDefinition) {
  const checklist = normalizeChecklistDefinition(value);
  if (!checklist) return '';

  const id = checklistId(checklist);
  const title = escapeHtml(checklist.title);
  const description = escapeHtml(checklist.description);
  const itemCount = String(checklist.items.length).padStart(2, '0');
  const items = checklist.items
    .map(
      (item, index) => `
        <li data-checklist-item>
          <label>
            <input type="checkbox" data-checklist-checkbox data-index="${index}" />
            <span class="checklist-item__box" aria-hidden="true">
              <svg viewBox="0 0 20 20"><path d="m4 10 4 4 8-9"></path></svg>
            </span>
            <span class="checklist-item__copy">${escapeHtml(item)}</span>
            <span class="checklist-item__number" aria-hidden="true">${String(index + 1).padStart(2, '0')}</span>
          </label>
        </li>`,
    )
    .join('');

  return `
    <div class="checklist-embed" data-checklist-embed>
      <section
        class="checklist-board"
        data-checklist-board
        data-description="${description}"
        data-title="${title}"
        aria-labelledby="${id}"
      >
        <div class="checklist-board__inner">
          <header class="checklist-board__header">
            <div class="checklist-board__brand">
              <img
                src="/brand/griffin-crest.png"
                alt=""
                width="1254"
                height="1254"
                loading="lazy"
                decoding="async"
              />
              <span>Griffin Clark<br /><small>Field checklist</small></span>
            </div>

            <div class="checklist-board__actions" aria-label="Checklist actions">
              <button class="checklist-action checklist-action--reset" type="button" data-checklist-reset disabled>
                <svg aria-hidden="true" viewBox="0 0 20 20">
                  <path d="M4 7a7 7 0 1 1-1 6M4 7V2m0 5h5"></path>
                </svg>
                <span>Reset</span>
              </button>
              <button class="checklist-action" type="button" data-checklist-download>
                <svg aria-hidden="true" viewBox="0 0 20 20">
                  <path d="M10 2v10m-4-4 4 4 4-4M3 15v3h14v-3"></path>
                </svg>
                <span>PDF</span>
              </button>
              <button
                class="checklist-action checklist-action--fullscreen"
                type="button"
                data-checklist-fullscreen
                aria-pressed="false"
              >
                <svg class="checklist-action__expand" aria-hidden="true" viewBox="0 0 20 20">
                  <path d="M8 3H3v5m9-5h5v5M8 17H3v-5m9 5h5v-5"></path>
                </svg>
                <svg class="checklist-action__collapse" aria-hidden="true" viewBox="0 0 20 20">
                  <path d="M3 8h5V3m9 5h-5V3M3 12h5v5m9-5h-5v5"></path>
                </svg>
                <span data-fullscreen-label>Fullscreen</span>
              </button>
            </div>

            <div class="checklist-board__title">
              <p class="eyebrow">Interactive field guide / ${itemCount}</p>
              <h2 id="${id}">${title}</h2>
              <p>${description}</p>
            </div>

            <div class="checklist-progress">
              <div class="checklist-progress__copy">
                <strong data-checklist-progress-text>0 of ${checklist.items.length} complete</strong>
                <span>Progress saves on this device</span>
              </div>
              <progress data-checklist-progress max="${checklist.items.length}" value="0">0%</progress>
            </div>
          </header>

          <ol class="checklist-items">${items}</ol>

          <footer class="checklist-board__footer">
            <p data-checklist-completion-message>Ready when you are.</p>
            <span>Check items here, then take them with you as a PDF.</span>
          </footer>
        </div>

        <p class="sr-only" aria-live="polite" data-checklist-announcement></p>
      </section>

      <noscript>
        <p class="checklist-noscript">Enable JavaScript to save progress, use fullscreen, and download the PDF.</p>
      </noscript>
    </div>`;
}
