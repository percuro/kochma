import { useT } from '../i18n';

interface Props {
  value: string;
  onChange: (value: string) => void;
  /** What the date says, in sight in front of the field */
  label: string;
  onBlur?: () => void;
  /** Taking the date away, when that is more than a change (default: onChange('')) */
  onClear?: () => void;
}

/**
 * A date that may stay empty: named in front of the field, with its own way back to "no date".
 * The picker of an iPhone has none: its "Reset" returns to what the field held when it opened
 * (today for an empty one), and an empty date field there shows nothing at all.
 */
export function DateField({ value, onChange, label, onBlur, onClear }: Props) {
  const t = useT();
  return (
    <span className="date-field">
      <label>
        <span>{label}</span>
        <input type="date" value={value} onChange={(event) => onChange(event.target.value)} onBlur={onBlur} />
      </label>
      <button type="button" className="button quiet icon" hidden={value === ''} onClick={onClear ?? (() => onChange(''))} aria-label={t.pantry.noDate} title={t.pantry.noDate}>
        <span aria-hidden="true">×</span>
      </button>
    </span>
  );
}
