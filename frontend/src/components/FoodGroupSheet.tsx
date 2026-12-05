import { useState, type FormEvent } from 'react';
import { useGroupMutation } from '../hooks/useGroupData';
import { useFoodGroups, useProducts } from '../hooks/useKitchen';
import { useT } from '../i18n';
import { errorText } from '../lib/api';
import type { FoodGroup, Product } from '../lib/types';
import { useFeedback } from './feedback-context';
import { queryState } from './queryState';
import { Sheet } from './Sheet';

/** The food groups to choose from, each a switch. */
export function FoodGroupChips({ groups, chosen, onToggle }: { groups: FoodGroup[]; chosen: string[]; onToggle: (key: string) => void }) {
  const names = useT().tastes.groupNames;
  return (
    <div className="chips">
      {groups.map((group) => (
        <button key={group.key} type="button" className="chip" aria-pressed={chosen.includes(group.key)} onClick={() => onToggle(group.key)}>
          {names[group.key] ?? group.name}
        </button>
      ))}
    </div>
  );
}

/**
 * What a product counts as, where a recipe says whom it does not suit: the app tells the groups
 * from the name, and where it is wrong it is put right here, for every recipe of the household.
 */
export function FoodGroupSheet({ productId, name, like, onClose }: { productId: number; name: string; like: string[]; onClose: () => void }) {
  const k = useT().kitchen;
  const products = useProducts();
  const groups = useFoodGroups();
  const product = products.data?.find((item) => item.id === productId);
  return (
    <Sheet title={k.countsAs(name)} onClose={onClose}>
      {like.length > 0 && <p className="notice info">{k.countsLike(like.join(', '))}</p>}
      {queryState([products, groups], !!products.data && !!groups.data)
        ?? (product ? <Editor product={product} groups={groups.data!} onClose={onClose} /> : <p className="subtle">{k.countsGone}</p>)}
    </Sheet>
  );
}

function Editor({ product, groups, onClose }: { product: Product; groups: FoodGroup[]; onClose: () => void }) {
  const t = useT();
  const k = t.kitchen;
  const { toast } = useFeedback();
  const [chosen, setChosen] = useState<string[]>(product.food_groups);
  const setGroups = useGroupMutation<string[] | null>('PUT', () => `/products/${product.id}/food-groups`, (value) => ({ food_groups: value }));
  const toggle = (key: string) => setChosen((current) => (current.includes(key) ? current.filter((item) => item !== key) : [...current, key]));
  const save = (value: string[] | null) =>
    setGroups.mutate(value, {
      onSuccess: () => {
        toast(t.common.saved);
        onClose();
      },
    });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    save(groups.map((group) => group.key).filter((key) => chosen.includes(key)));
  };
  return (
    <form className="form" onSubmit={submit}>
      <p className="subtle small m-0">{k.countsAsHint}</p>
      <FoodGroupChips groups={groups} chosen={chosen} onToggle={toggle} />
      {setGroups.isError && <p className="error" role="alert">{errorText(setGroups.error)}</p>}
      <div className="button-row">
        <button type="submit" className="button primary" disabled={setGroups.isPending}>{t.common.save}</button>
        <button type="button" className="button" onClick={onClose}>{t.common.cancel}</button>
        {product.food_groups_set && (
          <button type="button" className="button" disabled={setGroups.isPending} onClick={() => save(null)}>{k.groupsReset}</button>
        )}
      </div>
    </form>
  );
}
