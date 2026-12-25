import type { ReactNode } from 'react';

export interface Option<T extends string> {
  value: T;
  title: string;
  text?: string;
  badge?: string;
}

interface OptionsProps<T extends string> {
  /** What is chosen here; read out before the options */
  label: string;
  /** Of the radio buttons, one per page */
  name: string;
  /** Said already by a heading above */
  quiet?: boolean;
  value: T;
  options: Option<T>[];
  onChange: (value: T) => void;
  children?: ReactNode;
}

/** One of a few, each with a line on what it means. For short words without one, chips do. */
export function Options<T extends string>({ label, name, quiet, value, options, onChange, children }: OptionsProps<T>) {
  return (
    <fieldset className="plain options">
      <legend className={quiet ? 'sr-only' : undefined}>{label}</legend>
      {children}
      {options.map((option) => (
        <label key={option.value} className="option">
          <input type="radio" name={name} value={option.value} checked={option.value === value} onChange={() => onChange(option.value)} />
          <span className="main">
            <span className="title">{option.title}</span>
            {option.text && <span className="meta">{option.text}</span>}
          </span>
          {option.badge && <span className="badge accent">{option.badge}</span>}
        </label>
      ))}
    </fieldset>
  );
}
