/**
 * Runs `setUp` for this page and for every page the visitor moves to. Pages change
 * without a reload (see ClientRouter in BaseLayout), so a script runs only once.
 */
export function onEachPage(setUp: () => void) {
  setUp();
  document.addEventListener('astro:after-swap', setUp);
}
