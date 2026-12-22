/** Small answers of the page to a finger: the light under it, sparks, a shake. None of them carries meaning. */

export const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The light on a pane follows the finger (styles/glass.css reads --mx and --my). */
export function followTouch() {
  document.addEventListener(
    'pointerdown',
    (event) => {
      const lit = (event.target as Element | null)?.closest?.<HTMLElement>('.tile, .row');
      if (!lit) return;
      const box = lit.getBoundingClientRect();
      lit.style.setProperty('--mx', `${event.clientX - box.x}px`);
      lit.style.setProperty('--my', `${event.clientY - box.y}px`);
    },
    { passive: true },
  );
  // Safari on iPhone shows :active only on a page that listens for touches
  document.addEventListener('touchstart', () => {}, { passive: true });
}

/** A few sparks from the middle of an element, for something that is done. */
export function sparks(from: Element) {
  if (calm()) return;
  const box = from.getBoundingClientRect();
  const host = from.closest('dialog') ?? document.body;
  for (let index = 0; index < 12; index += 1) {
    const spark = document.createElement('i');
    const angle = (index / 12) * 2 * Math.PI + Math.random() * 0.5;
    const reach = 24 + Math.random() * 34;
    spark.className = 'glint';
    spark.style.left = `${box.x + box.width / 2 - 2}px`;
    spark.style.top = `${box.y + box.height / 2 - 2}px`;
    host.append(spark);
    const flight = spark.animate(
      [
        { transform: 'scale(1.3)', opacity: 1 },
        { transform: `translate(${Math.cos(angle) * reach}px, ${Math.sin(angle) * reach - 8}px) scale(.2)`, opacity: 0 },
      ],
      { duration: 520 + Math.random() * 380, easing: 'cubic-bezier(.1,.8,.3,1)' },
    );
    flight.onfinish = () => spark.remove();
    flight.oncancel = () => spark.remove();
  }
}

/** Every row of this entry shakes its head: it could not be saved and is back as it was. */
export function shake(entry: string) {
  if (calm()) return;
  for (const row of document.querySelectorAll(`[data-tick="${entry}"] .tick`)) {
    row.animate([{ transform: 'none' }, { transform: 'translateX(-5px)' }, { transform: 'translateX(5px)' }, { transform: 'none' }], { duration: 160, iterations: 2 });
  }
}
