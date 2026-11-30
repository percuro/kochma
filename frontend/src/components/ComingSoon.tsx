import type { ReactNode } from 'react';

/** A place of the app that exists in the navigation but has no content yet. */
export function ComingSoon({ title, text, icon }: { title: string; text: string; icon: ReactNode }) {
  return (
    <>
      <h1>{title}</h1>
      <div className="card soon">
        {icon}
        <p className="m-0">{text}</p>
      </div>
    </>
  );
}
