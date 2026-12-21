import { useId, useState } from 'react';
import { setAppearance, storedAppearance, type Appearance } from '../lib/appearance';

const OPTIONS: Appearance[] = ['auto', 'light', 'dark'];

/** Light or dark on this device; applies at once and is kept in this browser only. */
export function AppearanceChoice({ title, hint, options }: { title: string; hint: string; options: Record<Appearance, string> }) {
  const id = useId();
  const [value, setValue] = useState<Appearance>(storedAppearance);
  return (
    <section className="card" aria-labelledby={id}>
      <h2 className="mt-0" id={id}>{title}</h2>
      <div className="chips" role="group" aria-labelledby={id}>
        {OPTIONS.map((option) => (
          <button key={option} type="button" className="chip" aria-pressed={value === option} onClick={() => { setValue(option); setAppearance(option); }}>
            {options[option]}
          </button>
        ))}
      </div>
      <p className="hint">{hint}</p>
    </section>
  );
}
