import { useId, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRightIcon } from './Icons';

interface SettingRowProps {
  icon: ReactNode;
  title: string;
  /** What is set at the moment, in words */
  value?: ReactNode;
  badge?: ReactNode;
  /** Where it is changed: a page of its own … */
  to?: string;
  /** … or a sheet … */
  onOpen?: () => void;
  /** … or it happens at once: then without the arrow */
  onAct?: () => void;
  danger?: boolean;
  disabled?: boolean;
}

/** A setting in a group of rows: its name, what is set, and the way to change it. Nothing is edited here. */
export function SettingRow({ icon, title, value, badge, to, onOpen, onAct, danger, disabled }: SettingRowProps) {
  const look = danger ? 'row danger' : 'row';
  const inside = (
    <>
      <span className="row-icon">{icon}</span>
      <span className="main">
        <span className="title">{title}</span>
        {value && <span className="meta">{value}</span>}
      </span>
      {badge}
      {!onAct && <ChevronRightIcon />}
    </>
  );
  return (
    <li>
      {to ? <Link className={look} to={to} viewTransition>{inside}</Link> : <button type="button" className={look} onClick={onOpen ?? onAct} disabled={disabled}>{inside}</button>}
    </li>
  );
}

/** Rows that belong together, under a small label; `action` is the one thing to do for all of them. */
export function SettingGroup({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  const id = useId();
  const label = <h2 className="label" id={id}>{title}</h2>;
  return (
    <section aria-labelledby={id}>
      {action ? <div className="label-row">{label}{action}</div> : label}
      <ul className="group">{children}</ul>
    </section>
  );
}
