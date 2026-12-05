import { useState } from 'react';
import { useT } from '../i18n';
import type { TasteConflict, TasteDetail } from '../lib/types';
import { FoodGroupSheet } from './FoodGroupSheet';
import { AlertIcon } from './Icons';

/**
 * On a recipe: whom it does not suit and why, allergies first and marked by a sign, not by colour alone.
 * Where the server says why ("Rinderhack" counts as meat), each product opens what it counts as,
 * so a wrong guess from its name is put right where it shows.
 */
export function TasteNotice({ tastes }: { tastes: TasteConflict[] | undefined }) {
  const t = useT();
  const r = t.recipes;
  const [asking, setAsking] = useState<TasteDetail | null>(null);
  if (!tastes?.length) return null;
  const names = t.tastes.groupNames;
  // Other products it is taken for, by its name ("gemischtes Hackfleisch" for "Hackfleisch")
  const like = (detail: TasteDetail) => detail.products.filter((name) => name !== detail.name);
  const reason = (detail: TasteDetail) => [...detail.groups.map((key) => names[key] ?? key), ...like(detail)].join(', ');
  return (
    <div className="notice taste-notice">
      {tastes.map((taste) => {
        const allergy = taste.level === 'allergy';
        return (
          <p key={taste.eater_id} className={allergy ? 'm-0 taste allergy' : 'm-0 taste'}>
            {allergy && <AlertIcon />}
            {taste.details?.length ? (
              <span>
                {(allergy ? r.tasteAllergyLead : r.tasteDislikeLead)(taste.name)}{' '}
                {taste.details.map((detail, index) => (
                  <span key={detail.product_id}>
                    {index > 0 && ', '}
                    <button type="button" className="taste-item" onClick={() => setAsking(detail)} aria-label={r.tasteWhy(detail.name)}>
                      {detail.name}
                    </button>
                    {reason(detail) && ` (${reason(detail)})`}
                  </span>
                ))}
              </span>
            ) : (allergy ? r.tasteAllergy : r.tasteDislike)(taste.name, taste.items.join(', '))}
          </p>
        );
      })}
      {asking && <FoodGroupSheet productId={asking.product_id} name={asking.name} like={like(asking)} onClose={() => setAsking(null)} />}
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
      {/* Read after the meta line before it: "vegetarian, not for Sam", not "vegetarian not for Sam" */}
      <span className="sr-only">, </span>
      {allergy && <AlertIcon />}
      {r.notFor(tastes.map((taste) => taste.name).join(', '))}
    </span>
  );
}
