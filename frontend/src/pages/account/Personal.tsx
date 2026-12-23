import { useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useFeedback } from '../../components/feedback-context';
import { Options } from '../../components/Options';
import { ME_KEY } from '../../hooks/useMe';
import { useSession } from '../../hooks/useSession';
import { useT } from '../../i18n';
import { apiFetch, errorText } from '../../lib/api';
import type { Me } from '../../lib/types';

function useChangeMe(onSaved?: () => void) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (change: Partial<Pick<Me, 'display_name' | 'locale'>>) =>
      apiFetch<Me>('/v1/auth/me', { method: 'PATCH', body: JSON.stringify(change) }),
    onSuccess: (updated) => {
      queryClient.setQueryData(ME_KEY, updated);
      // The name stands in the lists of the households as well
      void queryClient.invalidateQueries({ queryKey: ['group'] });
      onSaved?.();
    },
  });
}

export function NameForm({ onDone }: { onDone: () => void }) {
  const t = useT();
  const me = useSession();
  const { toast } = useFeedback();
  const [name, setName] = useState(me.display_name);
  const save = useChangeMe(() => {
    toast(t.common.saved);
    onDone();
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    save.mutate({ display_name: name.trim() });
  };
  return (
    <form className="form" onSubmit={submit}>
      <label className="field">
        <span>{t.profile.displayName}</span>
        <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} autoComplete="nickname" />
      </label>
      {save.isError && <p className="error m-0" role="alert">{errorText(save.error)}</p>}
      <button type="submit" className="button primary" disabled={save.isPending || !name.trim() || name.trim() === me.display_name}>{t.common.save}</button>
    </form>
  );
}

/** Applies at once; '' follows the browser. */
export function LanguageChoice() {
  const p = useT().profile;
  const me = useSession();
  const save = useChangeMe();
  // What was tapped, until the server answered
  const chosen = save.isPending ? save.variables.locale : me.locale;
  return (
    <>
      <Options
        quiet
        name="language"
        label={p.language}
        value={chosen ?? ''}
        options={[{ value: '', title: p.languageAuto }, ...Object.entries(p.languages).map(([value, title]) => ({ value, title }))]}
        onChange={(value) => save.mutate({ locale: (value || null) as Me['locale'] })}
      />
      {save.isError && <p className="error" role="alert">{errorText(save.error)}</p>}
    </>
  );
}
