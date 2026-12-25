import { useSession } from '../../hooks/useSession';

/** Which household a key is for; only asked when there is more than one. */
export function HouseholdChoice({ label, value, onChange }: { label: string; value: number; onChange: (id: number) => void }) {
  const { groups } = useSession();
  if (groups.length < 2) return null;
  return (
    <label className="field">
      <span>{label}</span>
      <select value={value} onChange={(e) => onChange(Number(e.target.value))}>
        {groups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
      </select>
    </label>
  );
}
