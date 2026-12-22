import { createContext, useContext } from 'react';

export interface ConfirmOptions {
  confirmLabel?: string;
  danger?: boolean;
}

export interface Feedback {
  /** Short confirmation after an action, announced to screen readers. */
  toast: (message: string) => void;
  /** Accessible replacement for window.confirm. */
  confirm: (message: string, options?: ConfirmOptions) => Promise<boolean>;
  /** An open sheet, where messages show on top of it; null: on the page. */
  setHost: (host: HTMLElement | null) => void;
}

export const FeedbackContext = createContext<Feedback>({
  toast: () => undefined,
  confirm: async () => false,
  setHost: () => undefined,
});

export const useFeedback = () => useContext(FeedbackContext);
