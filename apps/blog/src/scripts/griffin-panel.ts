/*
 * Starts the griffin on every connection, however slow, unless the visitor's device asks
 * for reduced motion. The animation is about 130 KB compressed, so it loads after
 * everything else, and the still picture shows until it is ready.
 * This runs once per visit: the element it fills is carried from page to page.
 */
import type { createHunt } from './griffin/hunt.js';

type Hunt = Awaited<ReturnType<typeof createHunt>>;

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

  whenIdle(() => void start());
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
