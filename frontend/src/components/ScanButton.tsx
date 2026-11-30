import { lazy, Suspense, useState } from 'react';
import { BarcodeIcon } from './Icons';
import { useT } from '../i18n';
import type { PantryAction } from '../lib/pantry-outbox';
import type { StorageLocation } from '../lib/types';

// The scanner and its reader load on first use, not with the app
const ScanSheet = lazy(() => import('./ScanSheet').then((module) => ({ default: module.ScanSheet })));

/** A button that opens the barcode scanner. */
export function ScanButton(props: {
  mode: 'pantry' | 'shopping';
  places?: StorageLocation[];
  book?: (action: PantryAction) => void;
  addToList?: (text: string) => void;
}) {
  const s = useT().scan;
  const [open, setOpen] = useState(false);
  const title = props.mode === 'pantry' ? s.titlePantry : s.titleShopping;
  return (
    <>
      <button type="button" className="button" onClick={() => setOpen(true)} aria-label={title} title={title}>
        <BarcodeIcon /><span className="hide-narrow" aria-hidden="true">{s.open}</span>
      </button>
      {open && (
        <Suspense fallback={null}>
          <ScanSheet {...props} onClose={() => setOpen(false)} />
        </Suspense>
      )}
    </>
  );
}
