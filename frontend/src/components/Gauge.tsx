import type { CSSProperties } from 'react';
import { useT } from '../i18n';
import { AlertIcon, CheckIcon, MinusIcon } from './Icons';

/** How far the pantry goes, 0 to 1. The words or numbers beside it say the same. */
export function Gauge({ level, low }: { level: number; low?: boolean }) {
  return <span className={low ? 'gauge low' : 'gauge'} style={{ '--p': `${Math.round(level * 100)}%` } as CSSProperties} />;
}

/** Whether the pantry has what is needed (enough, short, missing): always a word with the symbol. */
export function StockState({ state }: { state: string }) {
  const words = useT().recipes.cover;
  if (!words[state]) return null;
  return (
    <span className={`stock-state ${state}`}>
      {state === 'enough' ? <CheckIcon /> : state === 'short' ? <MinusIcon /> : <AlertIcon />}{words[state]}
    </span>
  );
}
