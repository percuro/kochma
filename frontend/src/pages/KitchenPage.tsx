import { useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useFeedback } from '../components/feedback-context';
import { FoodGroupChips } from '../components/FoodGroupSheet';
import { ProductFood } from '../components/ProductFood';
import { ChevronLeftIcon, PencilIcon, SearchIcon } from '../components/Icons';
import { queryState } from '../components/queryState';
import { Tabs } from '../components/Tabs';
import { ProductPicture } from '../components/ProductPicture';
import { useFormat } from '../hooks/useFormat';
import { useGroupMutation, useGroupQuery, useParts } from '../hooks/useGroupData';
import { useAisles, useFoodGroups, useProducts } from '../hooks/useKitchen';
import { useT } from '../i18n';
import { errorText } from '../lib/api';
import { intlLocale } from '../lib/format';
import { parseFraction, showAmount } from '../lib/fraction';
import type { Aisle, FoodGroup, Product, UnitListed } from '../lib/types';

const TABS = ['products', 'units'] as const;
const SHOWN = 60;
const KINDS = ['mass', 'volume', 'count'] as const;
type Kind = (typeof KINDS)[number];
const BASE: Record<Kind, string> = { mass: 'g', volume: 'ml', count: '' };

const useUnitList = () => useGroupQuery<UnitListed[]>('/units');

/** Products and units of a household, kept in order: names, aisles, food groups, merging duplicates. */
export function KitchenPage() {
  const t = useT();
  const k = t.kitchen;
  return (
    <>
      <p className="m-0"><Link className="back" to="../../more" relative="path"><ChevronLeftIcon />{t.nav.more}</Link></p>
      <h1>{k.title}</h1>
      <Tabs id="kitchen" tabs={TABS} labels={k.tabs} label={k.tabsLabel}>
        {(tab) => (tab === 'products' ? <ProductsTab /> : <UnitsTab />)}
      </Tabs>
    </>
  );
}

// ---------- Products ----------

function ProductsTab() {
  const products = useProducts();
  const aisles = useAisles();
  const groups = useFoodGroups();
  const state = queryState([products, aisles, groups], !!products.data && !!aisles.data && !!groups.data);
  return state ?? <Products products={products.data!} aisles={aisles.data!} groups={groups.data!} />;
}

function Products({ products, aisles, groups }: { products: Product[]; aisles: Aisle[]; groups: FoodGroup[] }) {
  const t = useT();
  const s = t.shopping;
  const k = t.kitchen;
  const parts = useParts();
  const [search, setSearch] = useState('');
  const [chosen, setFilter] = useState<'all' | 'noAisle' | 'unused' | 'twice' | 'noFood'>('all');
  // "Apfel" next to "Äpfel": products from before the app took the two for one
  const twice = products.some((product) => product.same_as != null);
  // Once the last pair is merged, its filter goes, and with it what it hid
  const filter = chosen === 'twice' && !twice ? 'all' : chosen;
  const filters: (readonly ['noAisle' | 'unused' | 'twice' | 'noFood', string])[] = [
    ['noAisle', k.noAisleFilter], ['unused', k.unusedFilter],
    ...(parts.nutrition ? [['noFood', t.nutrition.noFoodFilter] as const] : []), ...(twice ? [['twice', k.twiceFilter] as const] : []),
  ];
  const [editing, setEditing] = useState<number | null>(null);
  const shown = useMemo(() => {
    const word = search.trim().toLocaleLowerCase();
    return products.filter(
      (product) =>
        // What is being edited stays where it is, also once it no longer fits the filter
        product.id === editing
        || (!word || product.name.toLocaleLowerCase().includes(word))
        && (filter !== 'noAisle' || product.aisle_id === null)
        && (filter !== 'unused' || product.recipes === 0)
        && (filter !== 'twice' || product.same_as != null)
        // In a recipe, and nobody knows which food it is: what the nutrition values leave out
        && (filter !== 'noFood' || (product.recipes > 0 && !product.nutrition?.code && !product.nutrition?.nothing && !product.nutrition?.set)),
    );
  }, [products, search, filter, editing]);
  return (
    <section className="card">
      <p className="subtle small mt-0">{k.productsHint}</p>
      {products.length === 0 ? <p className="empty">{s.noProducts}</p> : (
        <>
          <label className="search">
            <SearchIcon />
            <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={s.searchProducts} aria-label={s.searchProducts} />
          </label>
          <div className="chips scroll" role="group" aria-label={t.recipes.filter}>
            {filters.map(([value, label]) => (
              <button key={value} type="button" className="chip" aria-pressed={filter === value}
                onClick={() => setFilter(filter === value ? 'all' : value)}>{label}</button>
            ))}
          </div>
          <ul className="list">
            {shown.slice(0, SHOWN).map((product) =>
              editing === product.id ? (
                <ProductEditor key={product.id} product={product} products={products} groups={groups} onClose={() => setEditing(null)} />
              ) : (
                <ProductRow key={product.id} product={product} aisles={aisles} onEdit={() => setEditing(product.id)}
                  twin={products.find((other) => other.id === product.same_as)?.name} />
              ),
            )}
          </ul>
          {shown.length > SHOWN && <p className="subtle small">{s.moreProducts(shown.length - SHOWN)}</p>}
        </>
      )}
    </section>
  );
}

function groupList(product: Product, names: Record<string, string>): string {
  return product.food_groups.map((key) => names[key] ?? key).join(', ');
}

function ProductRow({ product, aisles, onEdit, twin }: { product: Product; aisles: Aisle[]; onEdit: () => void; twin?: string }) {
  const t = useT();
  const s = t.shopping;
  const move = useGroupMutation<number | null>('PATCH', () => `/products/${product.id}`, (aisleId) => ({ aisle_id: aisleId }));
  const groups = groupList(product, t.tastes.groupNames);
  const meta = [product.recipes > 0 ? s.inRecipes(product.recipes) : null, groups || null, twin ? s.sameAs(twin) : null].filter(Boolean).join(' · ');
  return (
    <li className="row wrap">
      <ProductPicture name={product.name} picture={product.picture} size="small" />
      <span className="main">
        <span className="title">{product.name}</span>
        {meta && <span className="meta">{meta}</span>}
      </span>
      <select className="aisle-select" value={product.aisle_id ?? ''} disabled={move.isPending} aria-label={s.aisleOf(product.name)}
        onChange={(e) => move.mutate(e.target.value === '' ? null : Number(e.target.value))}>
        <option value="">{s.noAisle}</option>
        {aisles.map((aisle) => <option key={aisle.id} value={aisle.id}>{aisle.name}</option>)}
      </select>
      <button type="button" className="icon-button" onClick={onEdit} aria-label={s.editProduct(product.name)}><PencilIcon /></button>
      {move.isError && <p className="error" role="alert">{errorText(move.error)}</p>}
    </li>
  );
}

/** Rename a product, say which food groups it belongs to, merge it into another name, or delete it. */
function ProductEditor({ product, products, groups, onClose }: {
  product: Product;
  products: Product[];
  groups: FoodGroup[];
  onClose: () => void;
}) {
  const t = useT();
  const s = t.shopping;
  const k = t.kitchen;
  const parts = useParts();
  const { toast } = useFeedback();
  const [name, setName] = useState(product.name);
  const [chosen, setChosen] = useState<string[]>(product.food_groups);
  const [into, setInto] = useState('');
  const rename = useGroupMutation<string>('PATCH', () => `/products/${product.id}`, (value) => ({ name: value }));
  const setGroups = useGroupMutation<string[] | null>('PUT', () => `/products/${product.id}/food-groups`, (value) => ({ food_groups: value }));
  const merge = useGroupMutation<number>('POST', () => `/products/${product.id}/merge`, (id) => ({ into: id }));
  const remove = useGroupMutation<void>('DELETE', () => `/products/${product.id}`);
  // The same thing in the other number: it comes into this product, which stays
  const twin = products.find((other) => other.id === product.same_as);
  const join = useGroupMutation<number>('POST', (id) => `/products/${id}/merge`, () => ({ into: product.id }));
  const failed = [rename, setGroups, merge, join, remove].find((mutation) => mutation.isError);
  const groupsChanged = chosen.length !== product.food_groups.length || chosen.some((key) => !product.food_groups.includes(key));
  const done = (message: string) => () => {
    toast(message);
    onClose();
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const renamed = name.trim() && name.trim() !== product.name;
    if (!renamed && !groupsChanged) return onClose();
    try {
      if (groupsChanged) await setGroups.mutateAsync(groups.map((group) => group.key).filter((key) => chosen.includes(key)));
      if (renamed) await rename.mutateAsync(name.trim());
      done(t.common.saved)();
    } catch {
      // Shown below the form
    }
  };
  const toggle = (key: string) => setChosen((current) => (current.includes(key) ? current.filter((item) => item !== key) : [...current, key]));
  return (
    <li className="row edit-row">
      <form className="form" onSubmit={(event) => void submit(event)}>
        {twin && (
          <div className="notice info">
            <p className="mt-0">{s.sameAsHint(twin.name)}</p>
            <button type="button" className="button small" disabled={join.isPending} onClick={() => join.mutate(twin.id, { onSuccess: done(s.merged) })}>
              {s.mergeWith(twin.name)}
            </button>
          </div>
        )}
        <label className="field">
          <span>{t.common.name}</span>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoFocus />
        </label>
        <fieldset className="field">
          <legend>
            {k.groups} {!product.food_groups_set && <span className="hint">({k.groupsSuggested})</span>}
          </legend>
          <p className="subtle small m-0">{k.groupsHint}</p>
          <FoodGroupChips groups={groups} chosen={chosen} onToggle={toggle} />
          {product.food_groups_set && (
            <button type="button" className="button small" disabled={setGroups.isPending}
              onClick={() => setGroups.mutate(null, { onSuccess: (value) => setChosen(value as string[]) })}>
              {k.groupsReset}
            </button>
          )}
        </fieldset>
        {parts.nutrition && <ProductFood product={product} />}
        <div className="button-row mt-0">
          <button type="submit" className="button primary" disabled={rename.isPending || setGroups.isPending}>{t.common.save}</button>
          <button type="button" className="button" onClick={onClose}>{t.common.cancel}</button>
          <span className="spacer" />
          <button type="button" className="button danger" disabled={remove.isPending} onClick={() => remove.mutate(undefined, { onSuccess: done(t.common.deleted) })}>
            {t.common.delete}
          </button>
        </div>
        <p className="m-0"><Link to={`../../pantry/${product.id}`} relative="path">{parts.pantry ? k.conversions : k.conversionsOnly}</Link></p>
        <label className="field">
          <span>{s.mergeInto} <span className="hint">{s.mergeHint}</span></span>
          <select value={into} onChange={(e) => setInto(e.target.value)}>
            <option value="">–</option>
            {products.filter((other) => other.id !== product.id).map((other) => <option key={other.id} value={other.id}>{other.name}</option>)}
          </select>
        </label>
        <div className="button-row mt-0">
          <button type="button" className="button" disabled={!into || merge.isPending} onClick={() => merge.mutate(Number(into), { onSuccess: done(s.merged) })}>
            {s.merge}
          </button>
        </div>
        {failed && <p className="error" role="alert">{errorText(failed.error)}</p>}
      </form>
    </li>
  );
}

// ---------- Units ----------

function UnitsTab() {
  const units = useUnitList();
  return queryState([units], !!units.data) ?? <Units units={units.data!} />;
}

function Units({ units }: { units: UnitListed[] }) {
  const k = useT().kitchen;
  const locale = intlLocale(useFormat().lang);
  const [editing, setEditing] = useState<number | null>(null);
  return (
    <>
      <p className="subtle small">{k.unitsHint}</p>
      {KINDS.map((kind) => {
        const size = (unit: UnitListed) => {
          const factor = unit.factor && kind !== 'count' ? parseFraction(unit.factor) : null;
          return factor ? k.equals(showAmount(factor, locale), BASE[kind]) : null;
        };
        const own = units.filter((unit) => unit.kind === kind).sort((a, b) => a.name.localeCompare(b.name, locale));
        if (!own.length) return null;
        return (
          <section key={kind} className="card">
            <h2 className="mt-0">{k.kinds[kind]}</h2>
            <ul className="list">
              {own.map((unit) =>
                editing === unit.id ? (
                  <UnitEditor key={unit.id} unit={unit} units={units} onClose={() => setEditing(null)} />
                ) : (
                  <li key={unit.id} className="row">
                    <span className="main">
                      <span className="title">{unit.plural && unit.plural !== unit.name ? `${unit.name} / ${unit.plural}` : unit.name}</span>
                      <span className="meta">
                        {[
                          size(unit),
                          unit.catalog ? k.catalog : null,
                          k.uses(unit.uses),
                        ].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                    <button type="button" className="icon-button" onClick={() => setEditing(unit.id)} aria-label={k.editUnit(unit.name)}><PencilIcon /></button>
                  </li>
                ),
              )}
            </ul>
          </section>
        );
      })}
      <NewUnit />
    </>
  );
}

/** Name and plural of a unit; a counting unit merges into another, an unused one is deleted. */
function UnitEditor({ unit, units, onClose }: { unit: UnitListed; units: UnitListed[]; onClose: () => void }) {
  const t = useT();
  const k = t.kitchen;
  const s = t.shopping;
  const { toast } = useFeedback();
  const [name, setName] = useState(unit.name);
  const [plural, setPlural] = useState(unit.plural ?? '');
  const [into, setInto] = useState('');
  const save = useGroupMutation<void>('PATCH', () => `/units/${unit.id}`, () => ({ name: name.trim(), plural: plural.trim() || null }));
  const merge = useGroupMutation<number>('POST', () => `/units/${unit.id}/merge`, (id) => ({ into: id }));
  const remove = useGroupMutation<void>('DELETE', () => `/units/${unit.id}`);
  const failed = [save, merge, remove].find((mutation) => mutation.isError);
  const done = (message: string) => () => {
    toast(message);
    onClose();
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return;
    if (name.trim() === unit.name && (plural.trim() || null) === unit.plural) return onClose();
    save.mutate(undefined, { onSuccess: done(t.common.saved) });
  };
  const others = units.filter((other) => other.kind === 'count' && other.id !== unit.id);
  return (
    <li className="row edit-row">
      <form className="form" onSubmit={submit}>
        <div className="add-row">
          <label className="grow">{k.unitName}
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={24} required autoFocus />
          </label>
          <label className="grow">{k.plural} <span className="hint">{k.pluralHint}</span>
            <input value={plural} onChange={(e) => setPlural(e.target.value)} maxLength={24} />
          </label>
        </div>
        <div className="button-row mt-0">
          <button type="submit" className="button primary" disabled={save.isPending}>{t.common.save}</button>
          <button type="button" className="button" onClick={onClose}>{t.common.cancel}</button>
          <span className="spacer" />
          {unit.uses === 0 && (
            <button type="button" className="button danger" disabled={remove.isPending} onClick={() => remove.mutate(undefined, { onSuccess: done(t.common.deleted) })}>
              {t.common.delete}
            </button>
          )}
        </div>
        {unit.kind === 'count' && others.length > 0 && (
          <>
            <label className="field">
              <span>{s.mergeInto} <span className="hint">{k.mergeUnitHint}</span></span>
              <select value={into} onChange={(e) => setInto(e.target.value)}>
                <option value="">–</option>
                {others.map((other) => <option key={other.id} value={other.id}>{other.name}</option>)}
              </select>
            </label>
            <div className="button-row mt-0">
              <button type="button" className="button" disabled={!into || merge.isPending} onClick={() => merge.mutate(Number(into), { onSuccess: done(s.merged) })}>
                {s.merge}
              </button>
            </div>
          </>
        )}
        {failed && <p className="error" role="alert">{errorText(failed.error)}</p>}
      </form>
    </li>
  );
}

function NewUnit() {
  const t = useT();
  const k = t.kitchen;
  const { toast } = useFeedback();
  const [name, setName] = useState('');
  const [plural, setPlural] = useState('');
  const [kind, setKind] = useState<Kind>('count');
  const [size, setSize] = useState('');
  const create = useGroupMutation<void>('POST', () => '/units', () => ({
    name: name.trim(),
    plural: plural.trim() || null,
    kind,
    factor: kind === 'count' ? null : size.trim().replace(',', '.'),
  }));
  const ready = name.trim() && (kind === 'count' || size.trim());
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!ready) return;
    create.mutate(undefined, {
      onSuccess: () => {
        toast(k.unitCreated(name.trim()));
        setName('');
        setPlural('');
        setSize('');
      },
    });
  };
  return (
    <section className="card">
      <h2 className="mt-0">{k.newUnit}</h2>
      <form className="form" onSubmit={submit}>
        <div className="add-row">
          <label className="grow">{k.unitName}
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={24} />
          </label>
          <label className="grow">{k.plural} <span className="hint">{k.pluralHint}</span>
            <input value={plural} onChange={(e) => setPlural(e.target.value)} maxLength={24} />
          </label>
        </div>
        <div className="add-row">
          <label className="grow">{k.kind}
            <select value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
              {KINDS.map((value) => <option key={value} value={value}>{k.kindNames[value]}</option>)}
            </select>
          </label>
          {kind !== 'count' && (
            <label className="grow">{k.size(BASE[kind])}
              <input value={size} onChange={(e) => setSize(e.target.value)} inputMode="decimal" maxLength={12} />
            </label>
          )}
        </div>
        <div className="button-row mt-0">
          <button type="submit" className="button primary" disabled={!ready || create.isPending}>{t.tastes.add}</button>
        </div>
        {create.isError && <p className="error" role="alert">{errorText(create.error)}</p>}
      </form>
    </section>
  );
}
