import { useId } from 'react';
import { useT } from '../i18n';

/** A star in the style of the icon set (24 px grid, 2 px stroke), filled when chosen. Only this app rates. */
function StarIcon({ filled }: { filled: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" fill={filled ? 'currentColor' : 'none'} stroke="currentColor"
      strokeWidth={2} strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3.5l2.6 5.3 5.9.9-4.25 4.1 1 5.8L12 16.9l-5.25 2.7 1-5.8L3.5 9.7l5.9-.9z" />
    </svg>
  );
}

/**
 * One to five stars as a group of radio buttons: arrow keys move between them, a screen reader
 * says "3 of 5 stars". With a rating there is a button to take it back.
 */
export function StarRating({ value, onChange, label }: { value: number | null; onChange: (stars: number | null) => void; label: string }) {
  const r = useT().recipes;
  const name = useId();
  return (
    <fieldset className="stars">
      <legend className="label">{label}</legend>
      <div className="stars-row">
        {[1, 2, 3, 4, 5].map((stars) => (
          <label key={stars} className="star">
            {/* Invisible but over the whole star: the native radio takes clicks, keys and the screen reader */}
            <input type="radio" name={name} value={stars} checked={value === stars} aria-label={r.stars(stars)}
              onChange={() => onChange(stars)} />
            <StarIcon filled={value !== null && stars <= value} />
          </label>
        ))}
        {value !== null && (
          <button type="button" className="link-button small" onClick={() => onChange(null)}>{r.unrate}</button>
        )}
      </div>
    </fieldset>
  );
}

/** Stars as text, for a list: "★ 4,5" with the words for a screen reader. */
export function RatingBadge({ rating, locale }: { rating: number; locale: string }) {
  const r = useT().recipes;
  const text = rating.toLocaleString(locale, { minimumFractionDigits: rating % 1 ? 1 : 0, maximumFractionDigits: 1 });
  return (
    <span className="rating" title={r.ratedOf(text)}>
      <span aria-hidden="true">★ {text}</span>
      <span className="sr-only">{r.ratedOf(text)}</span>
    </span>
  );
}
