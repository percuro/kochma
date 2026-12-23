import { useState } from 'react';
import { setAppearance, storedAppearance, type Appearance } from '../lib/appearance';
import { Options } from './Options';

const CHOICES: Appearance[] = ['auto', 'light', 'dark'];

/** Light or dark on this device; applies at once and is kept in this browser only. */
export function AppearanceChoice({ label, options }: { label: string; options: Record<Appearance, string> }) {
  const [value, setValue] = useState<Appearance>(storedAppearance);
  const choose = (next: Appearance) => {
    setValue(next);
    setAppearance(next);
  };
  return <Options quiet label={label} name="appearance" value={value} options={CHOICES.map((choice) => ({ value: choice, title: options[choice] }))} onChange={choose} />;
}
