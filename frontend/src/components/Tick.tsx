import { CheckIcon } from './Icons';
import { sparks } from '../lib/touch';

/**
 * The round mark of something that gets done (styles/glass.css), over a real checkbox: it says its state,
 * takes the keyboard and the focus. Placed in a <label>, the whole row is the target.
 */
export function Tick({ checked, disabled, onChange }: { checked: boolean; disabled?: boolean; onChange: (checked: boolean) => void }) {
  return (
    <span className={checked ? 'tick on' : 'tick'}>
      <input type="checkbox" checked={checked} disabled={disabled}
        onChange={(event) => {
          if (event.target.checked) sparks(event.target);
          onChange(event.target.checked);
        }} />
      <CheckIcon />
    </span>
  );
}
