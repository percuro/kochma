import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useFeedback } from './feedback-context';
import { ShareLink } from './ShareLink';
import { groupKey, useGroupId } from '../hooks/useGroupData';
import { useMeta } from '../hooks/useMeta';
import { useOnline } from '../hooks/useOnline';
import { useT } from '../i18n';
import { apiFetch, errorText } from '../lib/api';
import type { Recipe, RecipeShare } from '../lib/types';

/**
 * A link that shows this recipe to someone without an account. Made on the first tap; after that
 * the same link is shown again, to pass on or to take back.
 */
export function ShareRecipe({ recipe }: { recipe: Recipe }) {
  const t = useT();
  const s = t.recipes.sharing;
  const gid = useGroupId();
  const queryClient = useQueryClient();
  const online = useOnline();
  const meta = useMeta();
  const { confirm, toast } = useFeedback();
  const [open, setOpen] = useState(false);
  const path = `/v1/groups/${gid}/recipes/${recipe.id}/share`;
  const refresh = () => queryClient.invalidateQueries({ queryKey: groupKey(gid) });
  const make = useMutation({
    mutationFn: () => apiFetch<RecipeShare>(path, { method: 'POST' }),
    onSuccess: async () => {
      await refresh();
      setOpen(true);
    },
  });
  const takeBack = useMutation({
    mutationFn: () => apiFetch<void>(path, { method: 'DELETE' }),
    onSuccess: async () => {
      setOpen(false);
      await refresh();
      toast(s.takenBack);
    },
  });
  if (!meta.data?.recipe_sharing) return null;
  const link = recipe.share ?? null;

  const ask = async () => {
    if (await confirm(s.takeBackConfirm, { confirmLabel: s.takeBack, danger: true })) takeBack.mutate();
  };

  return (
    <>
      <button type="button" className="link-button" aria-expanded={link ? open : undefined} disabled={!link && (!online || make.isPending)}
        onClick={() => { if (link) setOpen((now) => !now); else make.mutate(); }}>
        {link ? s.shared : s.share}
      </button>
      {open && link && (
        <div className="notice key-box share-box">
          <p className="m-0">{s.hint}</p>
          <ShareLink url={link.url} label={s.link} title={recipe.title} words={t.common.link}>
            <button type="button" className="button" disabled={!online || takeBack.isPending} onClick={() => void ask()}>{s.takeBack}</button>
          </ShareLink>
        </div>
      )}
      {(make.isError || takeBack.isError) && <p className="error" role="alert">{errorText(make.error ?? takeBack.error)}</p>}
    </>
  );
}
