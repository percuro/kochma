/*
 * Icons of fahrma, pomale, kochma, machma, vorzimma and rennma: one set, drawn on a 24 px grid with a 2 px stroke
 * and round ends; the colour comes from the text. This file is identical in all projects; it
 * comes from the design language (frontend/scripts/design-pull.sh).
 * See docs/design-language.md.
 */
const base = {
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
};

/* Places */
export const HomeIcon = () => (
  <svg {...base}><path d="M3 11l9-7 9 7" /><path d="M5 10v10h14V10" /></svg>
);
export const CalendarIcon = () => (
  <svg {...base}><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></svg>
);
export const ListIcon = () => (
  <svg {...base}><path d="M8 6h13M8 12h13M8 18h13" /><circle cx="3.5" cy="6" r="1" /><circle cx="3.5" cy="12" r="1" /><circle cx="3.5" cy="18" r="1" /></svg>
);
export const ScaleIcon = () => (
  <svg {...base}><path d="M12 3v18M5 7h14" /><path d="M5 7l-3 7a3 3 0 0 0 6 0z" /><path d="M19 7l-3 7a3 3 0 0 0 6 0z" /></svg>
);
export const UsersIcon = () => (
  <svg {...base}><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0" /><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6 6 0 0 1 3.5 6" /></svg>
);
export const UserIcon = () => (
  <svg {...base}><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></svg>
);
export const CheckCircleIcon = () => (
  <svg {...base}><circle cx="12" cy="12" r="9" /><path d="M8 12.5l3 3 5-6" /></svg>
);
export const WeekIcon = () => (
  <svg {...base}><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M9 5v14M15 5v14M3 12h18" /></svg>
);
export const ChartIcon = () => (
  <svg {...base}><path d="M5 20V10M12 20V4M19 20v-7" /></svg>
);
export const ChecklistIcon = () => (
  <svg {...base}><path d="M10 6h11M10 12h11M10 18h11" /><path d="M3 6l1.5 1.5L7 5M3 12l1.5 1.5L7 11M3 18l1.5 1.5L7 17" /></svg>
);

/* Things */
export const CarIcon = () => (
  <svg {...base}><path d="M3 13l2-5.5A2 2 0 0 1 6.9 6h10.2a2 2 0 0 1 1.9 1.5L21 13" /><rect x="2" y="13" width="20" height="5" rx="1.5" /><circle cx="7" cy="18.5" r="1.5" /><circle cx="17" cy="18.5" r="1.5" /></svg>
);
export const FuelIcon = () => (
  <svg {...base}><path d="M4 21V5a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v16M3 21h13M4 10h11" /><path d="M15 8l3 2v7a1.5 1.5 0 0 0 3 0V9l-3-3" /></svg>
);
export const ReceiptIcon = () => (
  <svg {...base}><path d="M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2z" /><path d="M9 8h6M9 12h6" /></svg>
);
export const BoltIcon = () => (
  <svg {...base}><path d="M13 2L4 14h7l-1 8 9-12h-7z" /></svg>
);
export const BookIcon = () => (
  <svg {...base}><path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z" /><path d="M5 17a3 3 0 0 1 3-3h11" /></svg>
);
export const PotIcon = () => (
  <svg {...base}><path d="M5 11h14v5a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3z" /><path d="M2.5 13.5H5M19 13.5h2.5M6 7.5h12M12 5v2.5" /></svg>
);
export const BasketIcon = () => (
  <svg {...base}><path d="M3 10h18l-1.7 8.4a2 2 0 0 1-2 1.6H6.7a2 2 0 0 1-2-1.6z" /><path d="M8 10l3-6M16 10l-3-6" /></svg>
);
export const PantryIcon = () => (
  <svg {...base}><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M4 9h16M4 15h16M8 6v3M12 11.5V15M15.5 12.5V15" /></svg>
);
export const ClockIcon = () => (
  <svg {...base}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
);
export const SearchIcon = () => (
  <svg {...base}><circle cx="11" cy="11" r="7" /><path d="M16.5 16.5L21 21" /></svg>
);

/* Actions and states */
export const CheckIcon = () => (
  <svg {...base}><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
);
export const PlusIcon = () => (
  <svg {...base}><path d="M12 5v14M5 12h14" /></svg>
);
export const MinusIcon = () => (
  <svg {...base}><path d="M5 12h14" /></svg>
);
export const UndoIcon = () => (
  <svg {...base}><path d="M9 14L4 9l5-5" /><path d="M4 9h10a6 6 0 0 1 0 12h-3" /></svg>
);
export const BarcodeIcon = () => (
  <svg {...base}><path d="M4 6v12M8 6v12M11 6v12M15 6v12M18 6v12M21 6v12" /></svg>
);
export const RepeatIcon = () => (
  <svg {...base}><path d="M17 2l3 3-3 3" /><path d="M4 11V9a4 4 0 0 1 4-4h12M7 22l-3-3 3-3" /><path d="M20 13v2a4 4 0 0 1-4 4H4" /></svg>
);
export const SkipIcon = () => (
  <svg {...base}><path d="M5 5l9 7-9 7z" /><path d="M19 5v14" /></svg>
);
export const MoreIcon = () => (
  <svg {...base}><path d="M5 12h.01M12 12h.01M19 12h.01" strokeWidth="3.4" /></svg>
);
export const PencilIcon = () => (
  <svg {...base}><path d="M4 20h4L19.5 8.5a2.1 2.1 0 0 0-3-3L5 17v3z" /><path d="M14.5 6.5l3 3" /></svg>
);
export const ChevronLeftIcon = () => (
  <svg {...base}><path d="M15 5l-7 7 7 7" /></svg>
);
export const ChevronRightIcon = () => (
  <svg {...base}><path d="M9 5l7 7-7 7" /></svg>
);
export const ArrowUpIcon = () => (
  <svg {...base}><path d="M12 19V5M6 11l6-6 6 6" /></svg>
);
export const ArrowDownIcon = () => (
  <svg {...base}><path d="M12 5v14M6 13l6 6 6-6" /></svg>
);
export const GripIcon = () => (
  <svg {...base} fill="currentColor" stroke="none"><circle cx="9" cy="6" r="1.6" /><circle cx="15" cy="6" r="1.6" /><circle cx="9" cy="12" r="1.6" /><circle cx="15" cy="12" r="1.6" /><circle cx="9" cy="18" r="1.6" /><circle cx="15" cy="18" r="1.6" /></svg>
);
export const InfoIcon = () => (
  <svg {...base}><circle cx="12" cy="12" r="9" /><path d="M12 11v6M12 7.5v.5" /></svg>
);
export const AlertIcon = () => (
  <svg {...base}><path d="M12 3.5L2.5 20h19z" /><path d="M12 10v5M12 17.5v.5" /></svg>
);

/* Boards and training (vorzimma, rennma) */
export const SunIcon = () => (
  <svg {...base}><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>
);
export const GridIcon = () => (
  <svg {...base}><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></svg>
);
export const PulseIcon = () => (
  <svg {...base}><path d="M3 12h4l2.5-6 4 12 2.5-6h5" /></svg>
);
export const ShoeIcon = () => (
  <svg {...base}><path d="M3 11l5-3.5 2.5 2.5 2-1.5 3 4.1 3.4.9c1.6.4 2.6 1.4 2.6 3a1.5 1.5 0 0 1-1.5 1.5H3z" /><path d="M3 15h18" /></svg>
);
export const BikeIcon = () => (
  <svg {...base}><circle cx="6" cy="16" r="3.5" /><circle cx="18" cy="16" r="3.5" /><path d="M6 16l4-8h5l3 8M10 8l4 8M9 5h3" /></svg>
);
export const WavesIcon = () => (
  <svg {...base}><path d="M3 8c1.5 0 1.5 1.5 3 1.5S7.5 8 9 8s1.5 1.5 3 1.5S13.5 8 15 8s1.5 1.5 3 1.5S19.5 8 21 8M3 14.5c1.5 0 1.5 1.5 3 1.5s1.5-1.5 3-1.5 1.5 1.5 3 1.5 1.5-1.5 3-1.5 1.5 1.5 3 1.5 1.5-1.5 3-1.5" /></svg>
);
export const DumbbellIcon = () => (
  <svg {...base}><path d="M6.5 7v10M3.5 9.5v5M17.5 7v10M20.5 9.5v5M6.5 12h11" /></svg>
);
export const HeartIcon = () => (
  <svg {...base}><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" /></svg>
);
export const BellIcon = () => (
  <svg {...base}><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 21h4" /></svg>
);
export const MoonIcon = () => (
  <svg {...base}><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" /></svg>
);
export const FlagIcon = () => (
  <svg {...base}><path d="M5 21V4M5 4h11l-1.5 4L16 12H5" /></svg>
);
export const SyncIcon = () => (
  <svg {...base}><path d="M20 11a8 8 0 0 0-14.5-4M4 13a8 8 0 0 0 14.5 4M5 3v4h4M19 21v-4h-4" /></svg>
);

/* Settings: what a row is about */
export const GlobeIcon = () => (
  <svg {...base}><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.5 2.6 3.7 5.6 3.7 9s-1.2 6.4-3.7 9c-2.5-2.6-3.7-5.6-3.7-9S9.5 5.6 12 3z" /></svg>
);
export const ContrastIcon = () => (
  <svg {...base}><circle cx="12" cy="12" r="9" /><path d="M12 3v18a9 9 0 0 0 0-18z" fill="currentColor" stroke="none" /></svg>
);
export const MailIcon = () => (
  <svg {...base}><rect x="3" y="5" width="18" height="14" rx="2.5" /><path d="M4 7.5l8 6 8-6" /></svg>
);
export const LinkIcon = () => (
  <svg {...base}><path d="M10 14a4 4 0 0 0 5.7 0l3.1-3.1a4 4 0 0 0-5.7-5.7L12 6.3" /><path d="M14 10a4 4 0 0 0-5.7 0l-3.1 3.1a4 4 0 0 0 5.7 5.7L12 17.7" /></svg>
);
export const LockIcon = () => (
  <svg {...base}><rect x="5" y="11" width="14" height="9" rx="2.5" /><path d="M8 11V8a4 4 0 0 1 8 0v3M12 15v1.5" /></svg>
);
export const KeyIcon = () => (
  <svg {...base}><circle cx="8" cy="15.5" r="4" /><path d="M11 12.5L19.5 4M16 7.5l3 3M13.5 10l1.8 1.8" /></svg>
);
export const DevicesIcon = () => (
  <svg {...base}><path d="M11 18H3.5M5 15.5V7a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v1" /><rect x="14" y="11" width="7" height="9.5" rx="1.8" /></svg>
);
export const ShieldIcon = () => (
  <svg {...base}><path d="M12 3l7 2.7v5.3c0 4.6-2.9 8.1-7 10-4.1-1.9-7-5.4-7-10V5.7z" /><path d="M9 12l2.2 2.2L15 10.3" /></svg>
);
export const DownloadIcon = () => (
  <svg {...base}><path d="M12 4v11M7.5 10.8L12 15.3l4.5-4.5M5 20h14" /></svg>
);
export const SlidersIcon = () => (
  <svg {...base}><path d="M4 7h9M19 7h1M4 17h1M11 17h9" /><circle cx="16" cy="7" r="2.5" /><circle cx="8" cy="17" r="2.5" /></svg>
);
export const LogoutIcon = () => (
  <svg {...base}><path d="M13 4H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h6M10 12h10.5M17 8.5l3.5 3.5-3.5 3.5" /></svg>
);
export const TrashIcon = () => (
  <svg {...base}><path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l.9 11.2a2 2 0 0 0 2 1.8h5.2a2 2 0 0 0 2-1.8L17.5 7M10.3 11v5M13.7 11v5" /></svg>
);
export const WatchIcon = () => (
  <svg {...base}><circle cx="12" cy="12" r="5.5" /><path d="M9 7l.7-4h4.6l.7 4M9 17l.7 4h4.6l.7-4M12 9.5V12l1.6 1" /></svg>
);
export const ShareIcon = () => (
  <svg {...base}><path d="M12 15V4M8 7.5L12 3.5l4 4M6.5 11H6a1.5 1.5 0 0 0-1.5 1.5V19A1.5 1.5 0 0 0 6 20.5h12a1.5 1.5 0 0 0 1.5-1.5v-6.5A1.5 1.5 0 0 0 18 11h-.5" /></svg>
);
