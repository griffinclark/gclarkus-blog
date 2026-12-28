/*
 * Decides whether the griffin moves, and runs its controls. The animation is about
 * 125 KB compressed, so it loads after everything else and only when it is wanted.
 * This runs once per visit: the element it controls is carried from page to page.
 */
import { type GriffinSetting, readSetting, settingCookie } from './griffin-setting';
import type { createHunt } from './griffin/hunt.js';
import { isSlowNetwork } from './slow-network';

type Hunt = Awaited<ReturnType<typeof createHunt>>;
type State = 'still' | 'loading' | 'playing' | 'paused' | 'failed';

const PATIENCE_MS = 6_000; // how long an unrequested download may take
const MAX_RESTARTS = 2;

const panel = document.querySelector<HTMLElement>('[data-griffin]');
if (panel) setUp(panel);

function setUp(panel: HTMLElement) {
  const find = <T extends HTMLElement>(name: string) =>
    panel.querySelector<T>(`[data-griffin-${name}]`)!;
  const stage = find('stage');
  const score = find('score');
  const status = find('status');
  const pauseButton = find<HTMLButtonElement>('pause');
  const pauseLabel = find('pause-label');
  const toggle = find<HTMLButtonElement>('toggle');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

  let state: State = 'still';
  let hunt: Hunt | undefined;
  let attempt: AbortController | undefined;
  let restarts = 0;

  function show(next: State, message = '') {
    state = next;
    const moving = next === 'playing' || next === 'paused';
    panel.dataset.state = next;
    status.textContent = message;
    pauseButton.hidden = !moving;
    pauseLabel.textContent = next === 'paused' ? 'Play' : 'Pause';
    toggle.textContent =
      next === 'failed'
        ? 'Try again'
        : moving || next === 'loading'
          ? 'Turn off animation'
          : 'Turn on animation';
    if (!moving) score.textContent = '';
  }

  function stop() {
    attempt?.abort();
    hunt?.destroy();
    hunt = undefined;
    show('still');
  }

  /** asked: the visitor pressed the button, so wait as long as it takes and report failures. */
  async function start(asked: boolean) {
    const { signal } = (attempt = new AbortController());
    show('loading', asked ? 'Loading…' : '');
    const patience = asked ? undefined : setTimeout(stop, PATIENCE_MS);

    try {
      const { createHunt } = await import('./griffin/hunt.js');
      if (signal.aborted) return;
      const ready = await createHunt(stage, {
        signal,
        onCatch: (caught) => {
          score.textContent = `${caught} caught`;
        },
        onLost: recover,
      });
      if (signal.aborted) return ready.destroy();
      hunt = ready;
      if (savedSetting() === 'paused') show('paused');
      else {
        hunt.play();
        show('playing');
      }
      score.textContent = `${matchMedia('(pointer: coarse)').matches ? 'Tap' : 'Click'} the sky to release prey`;
    } catch (error) {
      if (signal.aborted) return;
      console.warn('The griffin animation could not start.', error);
      if (asked) show('failed', 'The animation didn’t load.');
      else show('still');
    } finally {
      clearTimeout(patience);
    }
  }

  /** Phones drop graphics contexts from background tabs. Start again when the visitor is back. */
  function recover() {
    const wasPlaying = state === 'playing';
    stop();
    if (!wasPlaying || restarts >= MAX_RESTARTS) return;
    restarts += 1;
    const restart = () => {
      if (document.hidden) return;
      document.removeEventListener('visibilitychange', restart);
      if (state === 'still' && savedSetting() !== 'off') void start(false);
    };
    document.addEventListener('visibilitychange', restart);
    restart();
  }

  pauseButton.addEventListener('click', () => {
    if (state === 'playing') {
      hunt?.pause();
      show('paused');
      save('paused');
    } else if (state === 'paused') {
      hunt?.play();
      show('playing');
      save('on');
    }
  });

  toggle.addEventListener('click', () => {
    if (state === 'still' || state === 'failed') {
      save('on');
      void start(true);
    } else {
      save('off');
      stop();
    }
  });

  reducedMotion.addEventListener('change', () => {
    if (reducedMotion.matches && savedSetting() !== 'on') stop();
  });

  find('controls').hidden = false;

  const setting = savedSetting();
  if (setting) save(setting); // Safari forgets a script's cookies after a week, so renew it

  whenIdle(() => {
    if (state !== 'still') return;
    const setting = savedSetting();
    if (setting === 'off' || isSlowNetwork()) return;
    if (reducedMotion.matches && !setting) return;
    void start(false);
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

// Cookies can be blocked. The choice then lasts until the next full page load.
function savedSetting() {
  try {
    return readSetting(document.cookie);
  } catch {
    return null;
  }
}

function save(setting: GriffinSetting) {
  try {
    document.cookie = settingCookie(setting, location.protocol === 'https:');
  } catch {
    // Nothing to do.
  }
}
