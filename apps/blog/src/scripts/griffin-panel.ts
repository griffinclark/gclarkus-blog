/*
 * Decides whether the griffin moves. The animation is about 130 KB compressed, so it
 * loads after everything else and only when it is wanted.
 * This runs once per visit: the element it fills is carried from page to page.
 */
import type { createHunt } from './griffin/hunt.js';
import { isSlowNetwork } from './slow-network';

type Hunt = Awaited<ReturnType<typeof createHunt>>;

const PATIENCE_MS = 6_000; // how long the download may take
const MAX_RESTARTS = 2;

const panel = document.querySelector<HTMLElement>('[data-griffin]');
if (panel) setUp(panel);

function setUp(panel: HTMLElement) {
  const stage = panel.querySelector<HTMLElement>('[data-griffin-stage]')!;
  const hint = panel.querySelector<HTMLElement>('[data-griffin-hint]')!;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

  let hunt: Hunt | undefined;
  let attempt: AbortController | undefined;
  let restarts = 0;

  function stop() {
    attempt?.abort();
    hunt?.destroy();
    hunt = undefined;
    panel.dataset.state = 'still';
    hint.textContent = '';
  }

  async function start() {
    if (reducedMotion.matches) return;
    const { signal } = (attempt = new AbortController());
    const patience = setTimeout(stop, PATIENCE_MS);

    try {
      const { createHunt } = await import('./griffin/hunt.js');
      if (signal.aborted) return;
      const ready = await createHunt(stage, { signal, onLost: recover });
      if (signal.aborted) return ready.destroy();
      hunt = ready;
      hunt.play();
      panel.dataset.state = 'playing';
      hint.textContent = `${matchMedia('(pointer: coarse)').matches ? 'Tap' : 'Click'} the sky to release prey`;
    } catch (error) {
      if (!signal.aborted) console.warn('The griffin animation could not start.', error);
    } finally {
      clearTimeout(patience);
    }
  }

  /** Phones drop graphics contexts from background tabs. Start again when the visitor is back. */
  function recover() {
    const wasPlaying = Boolean(hunt);
    stop();
    if (!wasPlaying || restarts >= MAX_RESTARTS) return;
    restarts += 1;
    const restart = () => {
      if (document.hidden) return;
      document.removeEventListener('visibilitychange', restart);
      void start();
    };
    document.addEventListener('visibilitychange', restart);
    restart();
  }

  reducedMotion.addEventListener('change', () => {
    if (reducedMotion.matches) stop();
  });

  whenIdle(() => {
    if (!isSlowNetwork()) void start();
  });
}

/** Waits for the page to finish loading, then for a quiet moment. */
function whenIdle(callback: () => void) {
  const wait = () => {
    if ('requestIdleCallback' in window) window.requestIdleCallback(callback, { timeout: 2_000 });
    else setTimeout(callback, 200); // Safari
  };
  if (document.readyState === 'complete') wait();
  else window.addEventListener('load', wait, { once: true });
}
