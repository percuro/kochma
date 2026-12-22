import { useMemo, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import { useFeedback } from '../components/feedback-context';
import { AlertIcon, ChevronLeftIcon, PencilIcon } from '../components/Icons';
import { queryState } from '../components/queryState';
import { Sheet } from '../components/Sheet';
import { useGroupMutation, useGroupQuery } from '../hooks/useGroupData';
import { useFoodGroups, useProducts } from '../hooks/useKitchen';
import { useT } from '../i18n';
import { errorText } from '../lib/api';
import type { Dislike, DislikeLevel, Eater, FoodGroup, Product } from '../lib/types';

const useEaters = () => useGroupQuery<Eater[]>('/eaters');
// Ticked at once for "vegetarian": meat (with its parts), fish and seafood
const VEGETARIAN = ['meat', 'fish', 'crustaceans', 'molluscs'];

/** Everyone the household cooks for, and what each of them does not like or cannot eat. */
export function EatersPage() {
  const t = useT();
  const e = t.tastes;
  const eaters = useEaters();
  const groups = useFoodGroups();
  const [editing, setEditing] = useState<Eater | null>(null);
  const state = queryState([eaters, groups], !!eaters.data && !!groups.data);
  return (
    <>
      <p className="m-0"><Link className="back" to="../../more" relative="path"><ChevronLeftIcon />{t.nav.more}</Link></p>
      <h1>{e.title}</h1>
      <p className="subtle">{e.intro}</p>
      {state ?? (
        <>
          <ul className="group">
            {eaters.data!.map((eater) => (
              <EaterRow key={eater.id} eater={eater} onEdit={() => setEditing(eater)} />
            ))}
          </ul>
          <AddPerson />
          <p className="subtle small">{e.privacy}</p>
        </>
      )}
      {editing && groups.data && (
        <DislikesSheet eater={editing} groups={groups.data} onClose={() => setEditing(null)} />
      )}
    </>
  );
}

function dislikeText(dislike: Dislike, names: Record<string, string>): string {
  return dislike.food_group ? (names[dislike.food_group] ?? dislike.name) : dislike.name;
}

function EaterRow({ eater, onEdit }: { eater: Eater; onEdit: () => void }) {
  const t = useT();
  const e = t.tastes;
  const names = e.groupNames;
  const allergies = eater.dislikes.filter((d) => d.level === 'allergy').map((d) => dislikeText(d, names));
  const dislikes = eater.dislikes.filter((d) => d.level === 'dislike').map((d) => dislikeText(d, names));
  const who = eater.me ? `${eater.name} (${e.you})` : eater.name;
  return (
    <li className="row">
      <span className="main">
        <span className="title">{who}</span>
        <span className="meta">{eater.member ? e.member : e.person}</span>
        {allergies.length > 0 && (
          <span className="meta taste allergy"><AlertIcon />{e.levels.allergy}: {allergies.join(', ')}</span>
        )}
        {dislikes.length > 0 && <span className="meta">{e.levels.dislike}: {dislikes.join(', ')}</span>}
        {!eater.dislikes.length && <span className="meta">{e.nothing}</span>}
      </span>
      <button type="button" className="icon-button" onClick={onEdit} aria-label={e.edit(eater.name)}><PencilIcon /></button>
    </li>
  );
}

function AddPerson() {
  const t = useT();
  const e = t.tastes;
  const [name, setName] = useState('');
  const create = useGroupMutation<string>('POST', () => '/eaters', (value) => ({ name: value }));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (name.trim()) create.mutate(name.trim(), { onSuccess: () => setName('') });
  };
  return (
    <form className="add-row" onSubmit={submit}>
      <input value={name} onChange={(event) => setName(event.target.value)} maxLength={60} placeholder={e.addPerson} aria-label={e.addPerson} />
      <button type="submit" className="button" disabled={!name.trim() || create.isPending}>{e.add}</button>
      {create.isError && <p className="error" role="alert">{errorText(create.error)}</p>}
    </form>
  );
}

type Level = DislikeLevel | 'none';
/** A product the household knows (``id``), or a name typed by hand that becomes one when saved (``id`` null). */
type WantedProduct = { id: number | null; name: string; level: DislikeLevel };
type Wanted = { groups: Record<string, DislikeLevel>; products: WantedProduct[] };

const nameKey = (name: string) => name.trim().replace(/\s+/g, ' ').toLocaleLowerCase();
const productKey = (product: WantedProduct) => (product.id !== null ? `id:${product.id}` : `name:${nameKey(product.name)}`);

/** ``wanted`` with what was typed: the household's product of that name, or the name as a new one. */
function withTyped(wanted: Wanted, text: string, known: Product[]): Wanted {
  const name = text.trim().replace(/\s+/g, ' ');
  if (!name) return wanted;
  const match = known.find((product) => nameKey(product.name) === nameKey(name));
  const item: WantedProduct = match ? { id: match.id, name: match.name, level: 'dislike' } : { id: null, name, level: 'dislike' };
  const have = wanted.products.some((product) => productKey(product) === productKey(item) || nameKey(product.name) === nameKey(item.name));
  return have ? wanted : { ...wanted, products: [...wanted.products, item] };
}

function initial(eater: Eater): Wanted {
  const groups: Record<string, DislikeLevel> = {};
  const products: Wanted['products'] = [];
  for (const dislike of eater.dislikes) {
    if (dislike.food_group) groups[dislike.food_group] = dislike.level;
    else if (dislike.product_id !== null) products.push({ id: dislike.product_id, name: dislike.name, level: dislike.level });
  }
  return { groups, products };
}

/** What one person avoids: food groups and single products, each disliked or an allergy. */
function DislikesSheet({ eater, groups, onClose }: { eater: Eater; groups: FoodGroup[]; onClose: () => void }) {
  const t = useT();
  const e = t.tastes;
  const names = e.groupNames;
  const { toast, confirm } = useFeedback();
  const products = useProducts();
  const [wanted, setWanted] = useState<Wanted>(() => initial(eater));
  const [name, setName] = useState(eater.name);
  const [search, setSearch] = useState('');
  const save = useGroupMutation<Wanted>('PUT', () => `/eaters/${eater.id}/dislikes`, (value) => ({
    items: [
      ...Object.entries(value.groups).map(([key, level]) => ({ food_group: key, level })),
      ...value.products.map((product) =>
        product.id !== null ? { product_id: product.id, level: product.level } : { product_name: product.name, level: product.level }),
    ],
  }));
  const rename = useGroupMutation<string>('PATCH', () => `/eaters/${eater.id}`, (value) => ({ name: value }));
  const remove = useGroupMutation<void>('DELETE', () => `/eaters/${eater.id}`);
  const failed = [save, rename, remove].find((mutation) => mutation.isError);

  const setGroup = (key: string, level: Level) =>
    setWanted((current) => {
      const next = { ...current.groups };
      if (level === 'none') delete next[key];
      else next[key] = level;
      return { ...current, groups: next };
    });
  const setProduct = (key: string, level: Level) =>
    setWanted((current) => ({
      ...current,
      products: level === 'none'
        ? current.products.filter((product) => productKey(product) !== key)
        : current.products.map((product) => (productKey(product) === key ? { ...product, level } : product)),
    }));
  const addProduct = (product: Product) => {
    setWanted((current) =>
      current.products.some((item) => item.id === product.id)
        ? current
        : { ...current, products: [...current.products, { id: product.id, name: product.name, level: 'dislike' }] },
    );
    setSearch('');
  };
  // Typed and not picked: Enter takes the name instead of saving the sheet without it
  const addTyped = () => {
    setWanted((current) => withTyped(current, search, products.data ?? []));
    setSearch('');
  };
  const onSearchKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter' || !search.trim()) return;
    event.preventDefault();
    addTyped();
  };
  const vegetarian = () =>
    setWanted((current) => {
      const next = { ...current.groups };
      for (const key of VEGETARIAN) next[key] = next[key] ?? 'dislike';
      return { ...current, groups: next };
    });
  const found = useMemo(() => {
    const word = search.trim().toLocaleLowerCase();
    if (!word) return [];
    return (products.data ?? [])
      .filter((product) => product.name.toLocaleLowerCase().includes(word) && !wanted.products.some((item) => item.id === product.id))
      .slice(0, 8);
  }, [products.data, search, wanted.products]);
  // A name the household has no product for yet can be added as it is
  const typed = search.trim().replace(/\s+/g, ' ');
  const isNew = !!typed && !(products.data ?? []).some((product) => nameKey(product.name) === nameKey(typed))
    && !wanted.products.some((product) => nameKey(product.name) === nameKey(typed));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    try {
      if (!eater.member && name.trim() && name.trim() !== eater.name) await rename.mutateAsync(name.trim());
      // What is still in the search field counts too
      await save.mutateAsync(withTyped(wanted, search, products.data ?? []));
      toast(e.saved);
      onClose();
    } catch {
      // Shown in the sheet
    }
  };
  const askRemove = async () => {
    if (await confirm(e.confirmRemovePerson(eater.name), { confirmLabel: e.removePerson, danger: true })) {
      remove.mutate(undefined, { onSuccess: onClose });
    }
  };

  const groupRow = (group: FoodGroup) => (
    <LevelRow key={group.key} label={names[group.key] ?? group.name} value={wanted.groups[group.key] ?? 'none'}
      onChange={(level) => setGroup(group.key, level)} />
  );
  return (
    <Sheet title={e.edit(eater.name)} onClose={onClose}>
      <form className="form" onSubmit={(event) => void submit(event)}>
        {!eater.member && (
          <label>{e.name}
            <input value={name} onChange={(event) => setName(event.target.value)} maxLength={60} required data-first />
          </label>
        )}
        <div className="button-row mt-0">
          <button type="button" className="button small" onClick={vegetarian}>{e.vegetarian}</button>
          <span className="subtle small">{e.vegetarianHint}</span>
        </div>
        <fieldset>
          <legend>{e.allergens}</legend>
          <ul className="list">{groups.filter((group) => group.allergen).map(groupRow)}</ul>
        </fieldset>
        <fieldset>
          <legend>{e.others}</legend>
          <ul className="list">{groups.filter((group) => !group.allergen).map(groupRow)}</ul>
        </fieldset>
        <fieldset>
          <legend>{e.products}</legend>
          <p className="subtle small m-0">{e.productsHint}</p>
          <ul className="list">
            {wanted.products.map((product) => (
              <LevelRow key={productKey(product)} label={product.name} value={product.level} onChange={(level) => setProduct(productKey(product), level)} />
            ))}
          </ul>
          <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} onKeyDown={onSearchKey}
            placeholder={e.searchProduct} aria-label={e.addProduct} enterKeyHint="done" />
          {(found.length > 0 || isNew) && (
            <ul className="list pick-list" aria-label={e.addProduct}>
              {found.map((product) => (
                <li key={product.id}>
                  <button type="button" className="row pick" onClick={() => addProduct(product)}>
                    <span className="main"><span className="title">{product.name}</span></span>
                  </button>
                </li>
              ))}
              {isNew && (
                <li>
                  <button type="button" className="row pick" onClick={addTyped}>
                    <span className="main"><span className="title">{e.addNamed(typed)}</span></span>
                  </button>
                </li>
              )}
            </ul>
          )}
        </fieldset>
        {failed && <p className="error" role="alert">{errorText(failed.error)}</p>}
        <div className="button-row">
          <button type="submit" className="button primary" disabled={save.isPending || rename.isPending}>{t.common.save}</button>
          <button type="button" className="button" onClick={onClose}>{t.common.cancel}</button>
          <span className="spacer" />
          {!eater.member && (
            <button type="button" className="button danger" disabled={remove.isPending} onClick={() => void askRemove()}>{e.removePerson}</button>
          )}
        </div>
      </form>
    </Sheet>
  );
}

/** One food group or product: not avoided, disliked, or an allergy (a choice of three, not colour). */
function LevelRow({ label, value, onChange }: { label: string; value: Level; onChange: (level: Level) => void }) {
  const e = useT().tastes;
  const levels: Level[] = ['none', 'dislike', 'allergy'];
  return (
    <li className="row wrap">
      <span className="main"><span className="title">{label}</span></span>
      <span className="chips segmented levels" role="group" aria-label={e.levelOf(label)}>
        {levels.map((level) => (
          <button key={level} type="button" className={`chip ${level}`} aria-pressed={value === level} onClick={() => onChange(level)}>
            {level === 'allergy' && <AlertIcon />}{e.levels[level]}
          </button>
        ))}
      </span>
    </li>
  );
}
