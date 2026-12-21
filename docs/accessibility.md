# Accessibility

kochma aims at [WCAG 2.2](https://www.w3.org/TR/WCAG22/) level AA: usable with a keyboard alone, with a screen reader, with large text and at 320 px width, in the light and the dark scheme.

## What is built in

- **Keyboard:** every action works without a mouse. The focus ring is 3 px wide and has a contrast of at least 3 : 1. A "Skip to content" link leads past the navigation. Tabs (history, administration) move with the arrow keys, Home and End.
- **Changing pages:** after a change of page the focus moves to the start of the content, as after a page load, and screen readers announce the new page's heading. The window title names the page ("Rezepte · kochma").
- **State in words:** whether the pantry covers an ingredient (also for the whole week on the plan: there, not enough, missing, with the amounts; the level beside them only repeats it), a member who left or a failed login are said in text, not only shown by colour or an icon. Messages and errors are live regions.
- **Dialogs and sheets** (confirmations, planning, scanning, an entry of the plan) are native modal dialogs: the focus stays inside, Escape closes them, and the focus returns to the button that opened them. A sheet can be pulled down with a finger; the cross in its head and Escape do the same. Its heading takes the focus, so no keyboard or picker opens over it.
- **Cooking mode:** the arrow keys move between the steps (not while typing in a field); the new step is announced and takes the focus. The view has the whole screen; "Stop cooking" in its head is the way out, and the browser's Back works as everywhere.
- **Ratings** are five radio buttons ("3 of 5 stars"): the arrow keys move between them like any group of radio buttons.
- **Dragging is never the only way:** an entry of the plan can be dragged to another day with a mouse; the same is done in its sheet by keyboard, touch or screen reader. Where an entry is dropped is marked by a frame and the word "Here", not by colour alone, and the move is announced.
- **The barcode camera** is never the only way either: the number under the barcode can always be typed.
- **Text size:** on iPhone and iPad the text follows the system text size, because an installed web app has no browser zoom; elsewhere the browser's zoom and font size work without sideways scrolling down to 320 px.
- **Touch targets** are at least 44 px high.
- **Motion:** animations and transitions only run when the system does not ask for reduced motion.
- **Colour:** the colour pairs of the theme meet the WCAG contrast minimum in both schemes.

The rules behind this are part of the [design language](design-language.md).

## How it is checked

Automatically, for every change (see [Development](development.md)):

- `npm test` checks the colour pairs of the theme and of the glass against the contrast minimum in both schemes.
- The end-to-end tests run [axe](https://github.com/dequelabs/axe-core) with the WCAG 2.2 AA rules in Chromium and in WebKit on an iPhone screen, in both schemes, on:
  - every page of a group as it loads, the profile and the login page (`e2e/tests/design.spec.ts`);
  - every tab of the instance administration, the household page with an invitation link and its delete form, the confirmation dialog, the pages without an account (registration, forgotten password, an invalid invitation link) and the English interface (`e2e/tests/accessibility.spec.ts`);
  - the sheets open (planning, an entry of the plan, planning a recipe, the scanner with a wrong number) and pages in the state an action leaves them in (the end of cooking with what the pantry gives, putting away what was ticked, a shared link, a household that does not exist), in both schemes (`e2e/tests/dialogs.spec.ts`);
  - a recipe with a rating, the end of cooking with stars, the profile with a new key for other apps and the import of a household (`ratings.spec.ts`, `api.spec.ts`, `household-import.spec.ts`);
  - a recipe with its link, the page of a shared recipe as someone without an account sees it, a link that was taken back, and the profile with a calendar address (`share.spec.ts`).
  - a recipe with its nutrition values unfolded, and a product while its food is chosen (`nutrition.spec.ts`).
  - putting the shopping away with prices, a recipe with its cost unfolded, a product with its price, the plan with the week's cost, the proposal with its switch and the list with its sum (`prices.spec.ts`).
  - the pantry as tiles and a product with its picture and the emoji to choose from (`pantry-tiles.spec.ts`); an entry of the pantry with its date (`pantry.spec.ts`).
- `e2e/tests/screen-reader.spec.ts` holds what a screen reader gets where it is used most, as ARIA snapshots (roles, names and states): the shopping list, a step of cooking and the step after it (which takes the focus), the planning sheet with its chosen day, meal and kind, and the recipe list with whom a recipe does not suit.
- The same tests check that no page scrolls sideways at 320 px and that after a change of page the focus is at the content and the page is announced. Keyboard paths are tested with keys, not clicks: the tabs of the administration, the stars, the steps of cooking.

Automated tests find only part of all problems. Before every release the main ways are walked through by hand with VoiceOver on an iPhone, in the installed app: logging in, adding a recipe, cooking, planning, shopping, the pantry and "More", also with the largest text. The steps are in [Manual checks](manual-checks.md).

Last checked: 2026-12-05, 1.0.0-rc.1, VoiceOver on an iPhone, all eight steps passed.

## Known limits

- The interface is in German and English only.
- Push notifications come from the operating system; how they read out depends on it.
- The camera picture of the scanner says nothing to a screen reader; type the number instead.
- Checked by hand with VoiceOver on iPhone only. VoiceOver on macOS, TalkBack on Android, NVDA and JAWS on Windows and Orca on Linux are not checked by hand; reports from their users are welcome.

## Reporting a problem

If something does not work for you with a keyboard, a screen reader, a magnifier or another aid, please open an issue on GitHub and name the page, the device, the browser and the aid. Problems that block use are treated like bugs.
