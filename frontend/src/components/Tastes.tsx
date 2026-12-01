import { useT } from '../i18n';
import type { TasteConflict } from '../lib/types';
import { AlertIcon } from './Icons';

/** On a recipe: whom it does not suit and why, allergies first and marked by a sign, not by colour alone. */
export function TasteNotice({ tastes }: { tastes: TasteConflict[] | undefined }) {
  const r = useT().recipes;
  if (!tastes?.length) return null;
  return (
    <div className="notice taste-notice">
      {tastes.map((taste) => (
        <p key={taste.eater_id} className={taste.level === 'allergy' ? 'm-0 taste allergy' : 'm-0 taste'}>
          {taste.level === 'allergy' && <AlertIcon />}
          {(taste.level === 'allergy' ? r.tasteAllergy : r.tasteDislike)(taste.name, taste.items.join(', '))}
        </p>
      ))}
    </div>
  );
}

/** In a list of recipes: "not for Sam"; an allergy carries a sign. */
export function TasteMark({ tastes }: { tastes: TasteConflict[] | undefined }) {
  const r = useT().recipes;
  if (!tastes?.length) return null;
  const allergy = tastes.some((taste) => taste.level === 'allergy');
  return (
    <span className={allergy ? 'taste allergy' : 'taste'}>
      {allergy && <AlertIcon />}
      {r.notFor(tastes.map((taste) => taste.name).join(', '))}
    </span>
  );
}
