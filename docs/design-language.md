# Design language

kochma shares its design language with [fahrma](https://github.com/percuro/fahrma), a cost tracker for shared cars, and [pomale](https://github.com/percuro/pomale), a habit tracker, by the same author. All three are web apps that have to feel right in a browser tab and as an installed app on a phone's home screen. They share spacing, type, components and behaviour; colours, shapes and one signature element belong to each app alone.

The apps follow the ergonomic rules of iOS and Android (target sizes, navigation at the bottom, safe areas, the system font) but imitate neither system's look.

## Principles

1. **Entered in seconds.** The most frequent action is the largest area within reach of the thumb. One primary button per view.
2. **Calm and honest.** Colour stands for meaning (a state, the primary action). A state is always a word or a symbol; colour only supports it.
3. **Numbers are exact.** Digits of equal width, right-aligned in lists, and one large figure per view (`.figure`, `.stat.hero`).
4. **Content before frame.** Quiet panes with hairlines; forms and long lists carry no ornament. What floats (navigation, sheet, toast) has the deeper shadow.
5. **At home everywhere.** One layout for the tab, the home-screen app and a desktop window, driven by the window's width and the safe areas.
6. **One system, two characters.** The same anatomy, a different colour world, shape and signature.

## Foundation

| Topic | Rule |
|---|---|
| Spacing | 4 px steps, `--space-1` to `--space-7` (4 to 48 px) |
| Type | Instrument Sans (SIL Open Font License), served by the app itself, never fetched from elsewhere; headings in the face of each app. Sizes 12 / 14 / 16 / 18 / 24 px and a 32 px figure; nothing below 12 px. On iPhone and iPad the base size follows the system text size |
| Touch targets | At least 44 × 44 px (`--tap`), 8 px apart |
| Window classes | Compact below 600 px, medium up to 839 px, wide from 840 px. The navigation sits at the bottom up to 839 px and in the top bar from 840 px; content may use columns from 600 px |
| Content width | 46 rem, wide pages 64 rem |
| App frame | Top bar with the name and the account, opaque up to the edges (browsers take the colour of their own bars from it). Navigation with three to five places, each an icon and a short word, the active one with a pill. Safe areas on every side |
| Icons | One set (`components/Icons.tsx`): 24 px grid, 2 px stroke, round ends, colour from the text. No Unicode characters as icons |
| Contrast | Text 4.5 : 1, edges of controls and the focus ring 3 : 1, in the light and the dark scheme |
| Motion | 120 / 200 / 320 ms, one curve, feedback only, behind `prefers-reduced-motion` |

### Colour roles

Every colour in the interface is a role. Both apps define the same roles in their `styles/theme.css`, once for the light and once for the dark scheme:

- Surfaces: `--bg`, `--surface`, `--surface-2`, `--border` (hairline), `--border-strong` (edge of fields and buttons, at least 3 : 1)
- Text: `--text`, `--muted`
- Brand: `--accent` (links), `--accent-fill` / `--on-accent-fill` (primary button), `--accent-soft` / `--on-accent-soft`, `--highlight` / `--on-highlight` (the active place, "now")
- Frame: `--chrome`, `--on-chrome`, `--chrome-muted`, `--chrome-brand`, `--chrome-border`, `--chrome-focus`
- The featured card: `--feature-*` (at most one per view)
- Meaning: `--plus`, `--minus`, `--danger` / `--on-danger`, `--danger-text` / `--danger-bg`, `--warn-*`, `--info-*`, `--ok-*`
- Other: `--focus`, `--shadow`, the radii `--radius-s/m/l`, `--radius-button`, `--radius-field`, `--radius-pill`, and `--font-display`

`styles/tokens.test.ts` checks 40 pairs of these roles against the contrast minimum in both schemes, and that the theme defines exactly this set.

### Components

App frame (`.topbar`, `.brand`, `.appnav`, `.content`), button (`.button` with `.primary`, `.quiet`, `.danger`, `.small`, `.icon`), `.icon-button`, `.link-button`, field (`.field`, `.hint`, `.error`), `.chips` / `.chip`, `.stepper`, `.card` (and `.card.feature`), `.list` / `.row`, `.badge`, `.stats` / `.stat`, `.notice`, `.dialog` (a sheet from the bottom on a phone), `.toast`, `.banner`, tables.

### Glass, light and dark (v8)

`styles/glass.css` lays the look over these components. Its roles (`--pane`, `--lift`, `--float`, `--hair`, `--off`, `--lit` / `--on-lit`, `--mark-1` / `--mark-2` and others) are made from the colours of the theme, so each app keeps its own world; `styles/glass.test.ts` computes their contrast in both schemes.

- **Panes** instead of bordered surfaces, a floating navigation on a phone, and `.group`: rows on one pane, the line between them starting at the words.
- **Tiles** (`.tile`): the number or the sentence first, one instrument beside it and never instead of it, at most four in a view. Forms and long lists have none.
- **Sheets** (`hooks/useSheet.ts`) are pulled down by their head; Escape, the cross and a tap beside them close them as well.
- **Movement answers a finger** (`lib/touch.ts`): what is tapped gives way a little, a tick gives off a few sparks. Everything a gesture does, a button does too, and with *Reduce motion* none of it moves.
- **Light, dark or as the device** (`components/AppearanceChoice.tsx`, `lib/appearance.ts`): chosen in the profile, for this device.

### Settings (since version 9)

Profile, household, administration and the place *More* are groups of rows (`components/SettingRow.tsx`): an icon, the name, below it in words what is set, an arrow. Nothing is edited on the overview; a row opens a sheet.

- The arrow means "leads on". What happens at once, such as logging out, is a row without one.
- A choice of a few saves at once (`components/Options.tsx`); there is a *Save* button only where fields belong together.
- One person is one row. Removing and deleting are never in a list: they are the last row in the sheet of the thing, and the question names the thing and what follows.
- A link or a key that is shown once stands in a `components/CopyField.tsx`.
- Every sheet has an address (`?open=devices`, `hooks/useOpenSheet.ts`), so that another page can lead there and a reload keeps it.

## The character of kochma: aubergine

| | |
|---|---|
| Colour world | Aubergine on a warm white, in the dark scheme glass of dark aubergine; saffron only on the one highlighted card of a view |
| Frame | A light top bar, the name in aubergine |
| Primary button | Aubergine with white; in the dark scheme a light mauve with dark text |
| Headings | The system's serif face, as in a cookbook, also on the photos of recipes and in cooking mode |
| Shape | Medium corners: radii 8 / 12 / 18 px, larger on photos |
| Signature | The stock gauge, and an ingredient with its state in a word and a symbol: there, not enough, missing (`components/Gauge.tsx`) |
| Instrument | Steam over the next meal of today, on the highlighted tile of the plan |
| App icon | Aubergine, a pot drawn as a line, lid knob and steam in saffron |

Aubergine keeps its distance from the colours that carry meaning in all three apps (red for errors and deleting, yellow for warnings, green for "in order") and from the siblings: fahrma is ink blue and amber with a dark top bar, pomale moss green on paper.

## Files

```
frontend/src/index.css               the five layers, in order
frontend/src/styles/tokens.css       spacing, type, sizes, motion     shared
frontend/src/styles/base.css         element defaults                 shared
frontend/src/styles/components.css   components                       shared
frontend/src/styles/glass.css        glass, tiles, groups, sheets     shared
frontend/src/styles/utilities.css    helper classes, topmost layer    shared
frontend/src/styles/tokens.test.ts   contrast test of the theme       shared
frontend/src/styles/glass.test.ts    contrast test of the glass       shared
frontend/src/components/Icons.tsx    the icon set                     shared
frontend/src/components/AppearanceChoice.tsx  light, dark, as the device  shared
frontend/src/lib/appearance.ts       keeps and applies that choice    shared
frontend/src/lib/touch.ts            the answer to a finger           shared
frontend/src/hooks/useSheet.ts       a sheet that can be pulled down  shared
frontend/src/assets/fonts/           Instrument Sans and its licence  shared
frontend/scripts/design-pull.sh      takes the shared files in        shared
frontend/design-language.lock        the version they come from
frontend/src/styles/theme.css        colour roles, radii of kochma
frontend/src/styles/app.css          what only kochma has
frontend/src/app/icon.svg            app icon; `node scripts/icons.mjs` writes public/
```

The files marked *shared* are identical in fahrma, pomale, kochma and mochma; `theme.css` is the theme of kochma there. They come from the maintainer's design language, a private repository: `frontend/scripts/design-pull.sh` takes a tagged version of it, `frontend/design-language.lock` names that version, and `frontend/scripts/design-pull.sh --check` shows whether the copies still match it. The copies are checked in, so building never needs that repository. If a change to them is needed, make it here and say so in the pull request; the maintainer carries it into the design language and on to the other projects.

Checks: `npm test` (contrast of the theme and the glass), and in `e2e/tests/design.spec.ts` an automatic WCAG 2.2 AA scan of the main pages in both colour schemes, no sideways scrolling at 320 px, the window title and the position of the navigation.

## Sources

- Apple Human Interface Guidelines: [Tab bars](https://developer.apple.com/design/human-interface-guidelines/tab-bars), [Layout](https://developer.apple.com/design/human-interface-guidelines/layout), [Typography](https://developer.apple.com/design/human-interface-guidelines/typography), [Accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility), [Color](https://developer.apple.com/design/human-interface-guidelines/color), [Buttons](https://developer.apple.com/design/human-interface-guidelines/buttons)
- Material 3 and Android: [Window size classes](https://developer.android.com/develop/ui/compose/layouts/adaptive/use-window-size-classes), [Navigation bar](https://developer.android.com/develop/ui/compose/components/navigation-bar), [Touch target size](https://support.google.com/accessibility/android/answer/7101858)
- [WCAG 2.2](https://www.w3.org/TR/WCAG22/)
- web.dev: [PWA app design](https://web.dev/learn/pwa/app-design)
- [GOV.UK Design System: Layout](https://design-system.service.gov.uk/styles/layout/), [Nielsen Norman Group: 10 usability heuristics](https://www.nngroup.com/articles/ten-usability-heuristics/)
