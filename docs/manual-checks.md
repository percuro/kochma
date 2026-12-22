# Manual checks

The automated tests (see [Development](development.md)) run in Chromium and in WebKit on an iPhone screen. What they cannot do is done by hand on a real iPhone, with the app installed on the home screen, before every release that is not a release candidate: the camera, push notifications, the share sheet, a shop without a connection, and a screen reader. Note the date, the iOS version and what failed in the release's issue; a failure is fixed in another release candidate.

## VoiceOver

Settings → Accessibility → VoiceOver on (or triple-click the side button with the shortcut set up). Swipe right and left to move, double-tap to act. Each step passes when everything can be reached by swiping, every control says what it is and its state ("selected", "checked", "dimmed"), and nothing is read that is not meant for reading (marks like "▸", a name twice in a row).

1. **Log in** and choose a household. The page's name is read after every change of page.
2. **Add a recipe:** paste a link into the field on the recipes page and add it. "Saved" is read without moving there, and Edit, Discard and "Looks right" can be reached.
3. **Cook:** open a recipe, Cook. The step is read with "Step 1 of n"; Next reads the next step at once. Start a timer and hear it named. Tick an ingredient. Go to the end: Finished, then the stars ("3 of 5 stars", swipe up and down to change).
4. **Plan:** on the plan, plan "Tomorrow · Dinner". Each chip of day, meal and kind says whether it is chosen; the short days ("Mon 7") are understandable.
5. **Shop:** add a line, tick it off with one hand while walking. A ticked line says "checked" and moves to Done after a moment, without the focus jumping away.
6. **Pantry:** put away what was ticked, and look at what runs out soon.
7. **More:** swipe through every entry of More and of the profile, and log out.
8. **Large text:** Settings → Accessibility → Display & Text Size → Larger Text at the largest size: the shopping list, cooking and the plan stay usable without sideways scrolling.

## On the phone

- **Offline:** in flight mode tick off the shopping list, put things away, rate a recipe; with a connection again everything arrives, and a second device sees it within seconds.
- **Push:** turn on the reminders in the profile; in the morning what runs out, in the evening what to thaw or cook ahead for tomorrow.
- **Camera:** scan a barcode (butter), book it in twice; the second time the product is known.
- **Photos:** take a photo of a cookbook page and let it be read (with a key for the Anthropic API).
- **Other sites:** look at the new recipes of other sites, take one over, hide a site.
- **Counts as:** a vegan recipe ("vegan meatballs") shows no meat; in a meat recipe tap the ingredient and see what it counts as.
- **Share sheet and shortcut:** share a recipe page from Safari into the app; set up the shortcut "On the list" with a key and say "Milk on the list".
- **Import:** the export of another recipe app (Paprika, Mealie …) and the export of a household.
- **Tastes:** a child without an account who avoids mushrooms; recipes with mushrooms are marked, planning one someone is allergic to asks first.
- **The plan:** plan breakfast and a snack, an apple from the pantry and mark it eaten; on a computer drag an entry to another day.
- **Sheets:** pull a sheet of the plan down by its head, and close another with its cross; the page behind does not scroll along.
- **Appearance and units:** switch light, dark and automatic in the profile, and look at a recipe's photo and at cooking mode in both; merge two units for the same thing (such as "Stk" and "Stück") under products and units.
- **Meal prep:** cook on Sunday for Monday and Tuesday, two portions into the freezer.
- **A week in one go:** suggest a week, swap two days for something else, take it over and shop for it; after cooking, leave a note and find it before cooking again.
- **Shops and regular purchases:** two shops, switch between them in the shop, also in flight mode; milk every week is on the list on its day.
- **Out of the app:** subscribe to the plan in the iPhone's calendar and see a newly planned meal arrive; print a recipe (or save it as PDF) and look at the page; send a recipe's link to a device that is not logged in, open it there, and take the link back.
- **Nutrition:** open a recipe you know and compare a portion with the pack or a calculator; choose the food of five products that have none, and see the recipe count them.
- **Prices:** put a real shopping away with what the receipt says, then look at what a recipe you cook often costs per portion, at the week against a budget, and at the sum under the shopping list; suggest a week with "Plan cheaply".
- **Tiles:** switch the pantry to tiles and find three products by their pictures; give one product another emoji and one a photo of your own.
- **Demo:** an instance with `DEMO_MODE=on`: log in with the account the page names, try the plan and the list; the profile offers no password, keys or deletion.
