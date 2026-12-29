import { useMemo, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useFeedback } from '../../components/feedback-context';
import { Options } from '../../components/Options';
import { useGroupMutation } from '../../hooks/useGroupData';
import { ME_KEY } from '../../hooks/useMe';
import { useMoney } from '../../hooks/useMoney';
import { useI18n, useT } from '../../i18n';
import { errorText } from '../../lib/api';
import { isMoney, parseMoney } from '../../lib/money';
import type { Group } from '../../lib/types';

type Part = 'uses_pantry' | 'uses_costs' | 'uses_nutrition';
type Change = Partial<Pick<Group, 'name' | 'timezone' | 'language' | 'currency' | 'weekly_budget_cents' | Part>>;

/** Sends only what was changed; the name stands in the profile as well, which is loaded again. */
function useChangeGroup(onSaved?: () => void) {
  const queryClient = useQueryClient();
  const save = useGroupMutation<Change>('PATCH', () => '', (change) => change);
  const change = (body: Change) =>
    save.mutate(body, {
      onSuccess: () => {
        void queryClient.invalidateQueries({ queryKey: ME_KEY });
        onSaved?.();
      },
    });
  return { save, change };
}

interface FormProps {
  group: Group;
  onDone: () => void;
}

function useSavedAndDone(onDone: () => void) {
  const t = useT();
  const { toast } = useFeedback();
  return () => {
    toast(t.common.saved);
    onDone();
  };
}

export function GroupName({ group, onDone }: FormProps) {
  const t = useT();
  const [name, setName] = useState(group.name);
  const { save, change } = useChangeGroup(useSavedAndDone(onDone));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    change({ name: name.trim() });
  };
  return (
    <form className="form" onSubmit={submit}>
      <label className="field">
        <span>{t.group.rename}</span>
        <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} />
      </label>
      {save.isError && <p className="error m-0" role="alert">{errorText(save.error)}</p>}
      <button type="submit" className="button primary" disabled={save.isPending || !name.trim() || name.trim() === group.name}>{t.common.save}</button>
    </form>
  );
}

/** All IANA zones the browser knows; the current value is always offered. */
function useTimezones(current: string | null): string[] {
  return useMemo(() => {
    const supported = (Intl as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.('timeZone') ?? [];
    const zones = new Set(supported);
    if (current) zones.add(current);
    return [...zones].sort();
  }, [current]);
}

export function Timezone({ group, onDone }: FormProps) {
  const t = useT();
  const g = t.group;
  const [timezone, setTimezone] = useState(group.timezone ?? '');
  const zones = useTimezones(group.timezone);
  const { save, change } = useChangeGroup(useSavedAndDone(onDone));
  // The default label shows the server's zone only while the group uses it
  const serverZone = group.timezone ? '…' : group.effective_timezone;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    change({ timezone: timezone || null });
  };
  return (
    <form className="form" onSubmit={submit}>
      <label className="field">
        <span>{g.timezone}</span>
        <select value={timezone} onChange={(e) => setTimezone(e.target.value)}>
          <option value="">{g.timezoneDefault(serverZone)}</option>
          {zones.map((zone) => <option key={zone} value={zone}>{zone.replace(/_/g, ' ')}</option>)}
        </select>
      </label>
      {save.isError && <p className="error m-0" role="alert">{errorText(save.error)}</p>}
      <button type="submit" className="button primary" disabled={save.isPending || (timezone || null) === group.timezone}>{t.common.save}</button>
    </form>
  );
}

/** For units, aisles, places and meals that still have the names the app gave them. Applies at once. */
export function GroupLanguage({ group }: { group: Group }) {
  const g = useT().group;
  const { save, change } = useChangeGroup();
  // What was tapped, until the server answered
  const chosen = save.isPending ? (save.variables.language ?? group.language) : group.language;
  return (
    <>
      <Options
        quiet
        name="household-language"
        label={g.language}
        value={chosen}
        options={(['de', 'en'] as const).map((value) => ({ value, title: g.languages[value] }))}
        onChange={(language) => change({ language })}
      />
      {save.isError && <p className="error" role="alert">{errorText(save.error)}</p>}
    </>
  );
}

/** What the household uses beyond plan, recipes and shopping list. Applies at once, for everyone. */
export function PartSwitches({ group, isAdmin }: { group: Group; isAdmin: boolean }) {
  const g = useT().group;
  const { save, change } = useChangeGroup();
  const parts: [Part, string, string][] = [
    ['uses_pantry', g.partPantry, g.partPantryHint],
    ['uses_costs', g.partCosts, g.partCostsHint],
    ['uses_nutrition', g.partNutrition, g.partNutritionHint],
  ];
  return (
    <>
      <div className="form">
        {parts.map(([part, title, hint]) => {
          // What was tapped, until the server answered
          const on = (save.isPending ? save.variables[part] : undefined) ?? group[part] !== false;
          return (
            <label key={part} className="check">
              <input type="checkbox" checked={on} disabled={!isAdmin || save.isPending} onChange={() => change({ [part]: !on })} />
              <span>{title} <span className="hint">{hint}</span></span>
            </label>
          );
        })}
      </div>
      {!isAdmin && <p className="subtle small">{g.partsAdminOnly}</p>}
      {save.isError && <p className="error" role="alert">{errorText(save.error)}</p>}
    </>
  );
}

/** The currencies the server takes: those counted in hundredths */
const CURRENCIES = ['EUR', 'CHF', 'USD', 'GBP', 'SEK', 'NOK', 'DKK', 'PLN', 'CZK', 'HUF', 'CAD', 'AUD'];

export function Currency({ group, onDone }: FormProps) {
  const t = useT();
  const { lang } = useI18n();
  const [currency, setCurrency] = useState(group.currency);
  const { save, change } = useChangeGroup(useSavedAndDone(onDone));
  const names = useMemo(() => new Intl.DisplayNames([lang], { type: 'currency' }), [lang]);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    change({ currency });
  };
  return (
    <form className="form" onSubmit={submit}>
      <label className="field">
        <span>{t.cost.currency}</span>
        <select value={currency} onChange={(e) => setCurrency(e.target.value)}>
          {CURRENCIES.map((code) => <option key={code} value={code}>{code} · {names.of(code)}</option>)}
        </select>
      </label>
      {save.isError && <p className="error m-0" role="alert">{errorText(save.error)}</p>}
      <button type="submit" className="button primary" disabled={save.isPending || currency === group.currency}>{t.common.save}</button>
    </form>
  );
}

/** What a week of the plan may cost; empty: no budget. */
export function Budget({ group, onDone }: FormProps) {
  const t = useT();
  const money = useMoney();
  const [budget, setBudget] = useState(group.weekly_budget_cents === null ? '' : money.write(group.weekly_budget_cents));
  const { save, change } = useChangeGroup(useSavedAndDone(onDone));
  const cents = budget.trim() ? parseMoney(budget) : null;
  const valid = isMoney(budget);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    change({ weekly_budget_cents: cents });
  };
  return (
    <form className="form" onSubmit={submit}>
      <label className="field">
        <span>{t.cost.budget} <span className="hint">({money.symbol})</span></span>
        <input value={budget} onChange={(e) => setBudget(e.target.value)} inputMode="decimal" aria-invalid={!valid} aria-describedby={valid ? undefined : 'budget-problem'} />
      </label>
      {!valid && <p id="budget-problem" className="error m-0" role="alert">{t.cost.budgetInvalid}</p>}
      {save.isError && <p className="error m-0" role="alert">{errorText(save.error)}</p>}
      <button type="submit" className="button primary" disabled={save.isPending || !valid || cents === group.weekly_budget_cents}>{t.common.save}</button>
    </form>
  );
}
