import {
  normalizeChecklistDefinition,
  renderChecklistBoardHtml,
} from '../lib/checklist-markup';
import { buildChecklistPdf, checklistPdfFilename } from './checklist-pdf';

type FullscreenElement = HTMLElement & {
  webkitRequestFullscreen?: () => Promise<void> | void;
};

type FullscreenDocument = Document & {
  webkitExitFullscreen?: () => Promise<void> | void;
  webkitFullscreenElement?: Element | null;
};

function hydrateLiveChecklists() {
  const placeholders = document.querySelectorAll<HTMLElement>('[data-checklist-placeholder]');

  placeholders.forEach((placeholder) => {
    let items: unknown = [];

    try {
      items = JSON.parse(placeholder.dataset.checklistItems || '[]');
    } catch {
      items = [];
    }

    const checklist = normalizeChecklistDefinition({
      title: placeholder.dataset.checklistTitle,
      description: placeholder.dataset.checklistDescription,
      items,
    });

    if (checklist) {
      placeholder.outerHTML = renderChecklistBoardHtml(checklist);
    }
  });
}

function initializeChecklist(board: HTMLElement) {
  if (board.dataset.checklistReady === 'true') return;
  board.dataset.checklistReady = 'true';

  const checkboxes = [...board.querySelectorAll<HTMLInputElement>('[data-checklist-checkbox]')];
  const resetButton = board.querySelector<HTMLButtonElement>('[data-checklist-reset]');
  const downloadButton = board.querySelector<HTMLButtonElement>('[data-checklist-download]');
  const fullscreenButton = board.querySelector<HTMLButtonElement>('[data-checklist-fullscreen]');
  const fullscreenLabel = board.querySelector<HTMLElement>('[data-fullscreen-label]');
  const progress = board.querySelector<HTMLProgressElement>('[data-checklist-progress]');
  const progressText = board.querySelector<HTMLElement>('[data-checklist-progress-text]');
  const completionMessage = board.querySelector<HTMLElement>('[data-checklist-completion-message]');
  const announcement = board.querySelector<HTMLElement>('[data-checklist-announcement]');
  const title = board.dataset.title || 'Checklist';
  const description = board.dataset.description || '';
  const itemLabels = checkboxes.map(
    (checkbox) =>
      checkbox.closest('label')?.querySelector<HTMLElement>('.checklist-item__copy')?.textContent?.trim() || '',
  );
  const storageKey = `gc-checklist:${window.location.pathname}:${title}:${itemLabels.join('|')}`;
  let fallbackFullscreen = false;

  const fullscreenDocument = document as FullscreenDocument;
  const fullscreenBoard = board as FullscreenElement;

  const announce = (message: string) => {
    if (!announcement) return;
    announcement.textContent = '';
    window.setTimeout(() => {
      announcement.textContent = message;
    }, 50);
  };

  const saveProgress = () => {
    try {
      localStorage.setItem(
        storageKey,
        JSON.stringify(checkboxes.map((checkbox) => checkbox.checked)),
      );
    } catch {
      // The checklist remains fully usable when storage is unavailable.
    }
  };

  const updateProgress = () => {
    const completed = checkboxes.filter((checkbox) => checkbox.checked).length;
    const total = checkboxes.length;
    const percentage = total ? Math.round((completed / total) * 100) : 0;

    if (progress) progress.value = completed;
    if (progressText) progressText.textContent = `${completed} of ${total} complete`;
    if (resetButton) resetButton.disabled = completed === 0;
    if (completionMessage) {
      completionMessage.textContent =
        completed === total ? 'Checklist complete.' : completed ? 'Keep going.' : 'Ready when you are.';
    }

    board.classList.toggle('is-complete', completed === total);
    board.style.setProperty('--checklist-progress', `${percentage}%`);
  };

  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || '[]');
    if (Array.isArray(saved)) {
      checkboxes.forEach((checkbox, index) => {
        checkbox.checked = saved[index] === true;
      });
    }
  } catch {
    // Ignore malformed or unavailable local storage.
  }

  updateProgress();

  checkboxes.forEach((checkbox) => {
    checkbox.addEventListener('change', () => {
      saveProgress();
      updateProgress();
      const item =
        checkbox.closest('label')?.querySelector<HTMLElement>('.checklist-item__copy')?.textContent?.trim() ||
        'Checklist item';
      announce(`${item} ${checkbox.checked ? 'completed' : 'reopened'}.`);
    });
  });

  resetButton?.addEventListener('click', () => {
    checkboxes.forEach((checkbox) => {
      checkbox.checked = false;
    });
    saveProgress();
    updateProgress();
    checkboxes[0]?.focus();
    announce('Checklist reset.');
  });

  downloadButton?.addEventListener('click', () => {
    const pdf = buildChecklistPdf({
      title,
      description,
      items: itemLabels,
      checked: checkboxes.map((checkbox) => checkbox.checked),
    });
    const url = URL.createObjectURL(new Blob([pdf], { type: 'application/pdf' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = checklistPdfFilename(title);
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
    announce('Branded PDF downloaded.');
  });

  const isNativeFullscreen = () =>
    document.fullscreenElement === board || fullscreenDocument.webkitFullscreenElement === board;

  const updateFullscreenButton = () => {
    const active = fallbackFullscreen || isNativeFullscreen();
    fullscreenButton?.setAttribute('aria-pressed', String(active));
    if (fullscreenLabel) fullscreenLabel.textContent = active ? 'Exit' : 'Fullscreen';
    board.classList.toggle('is-native-fullscreen', isNativeFullscreen());
    if (!active) document.body.classList.remove('checklist-modal-open');
  };

  const enterFallbackFullscreen = () => {
    fallbackFullscreen = true;
    board.classList.add('is-immersive');
    document.body.classList.add('checklist-modal-open');
    updateFullscreenButton();
    announce('Fullscreen checklist opened. Press Escape to exit.');
  };

  const exitFullscreen = async () => {
    if (fallbackFullscreen) {
      fallbackFullscreen = false;
      board.classList.remove('is-immersive');
      document.body.classList.remove('checklist-modal-open');
      updateFullscreenButton();
      fullscreenButton?.focus();
      return;
    }

    if (document.fullscreenElement) {
      await document.exitFullscreen();
    } else if (fullscreenDocument.webkitFullscreenElement) {
      await fullscreenDocument.webkitExitFullscreen?.();
    }
  };

  fullscreenButton?.addEventListener('click', async () => {
    if (fallbackFullscreen || isNativeFullscreen()) {
      await exitFullscreen();
      return;
    }

    try {
      if (fullscreenBoard.requestFullscreen) {
        await fullscreenBoard.requestFullscreen();
      } else if (fullscreenBoard.webkitRequestFullscreen) {
        await fullscreenBoard.webkitRequestFullscreen();
      } else {
        enterFallbackFullscreen();
      }
    } catch {
      enterFallbackFullscreen();
    }

    updateFullscreenButton();
  });

  document.addEventListener('fullscreenchange', updateFullscreenButton);
  document.addEventListener('webkitfullscreenchange', updateFullscreenButton);
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && fallbackFullscreen) {
      void exitFullscreen();
    }
  });
}

export function initializeChecklists() {
  hydrateLiveChecklists();
  document.querySelectorAll<HTMLElement>('[data-checklist-board]').forEach(initializeChecklist);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initializeChecklists, { once: true });
} else {
  initializeChecklists();
}

document.addEventListener('astro:page-load', initializeChecklists);
