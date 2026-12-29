# Design notes

Why kochma works the way it does. The parts every household app needs (accounts, households, links, offline start) come from its sibling [fahrma](https://github.com/percuro/fahrma); this file grows with the kitchen.

## What it is for

One household shares its recipes, a meal plan, a shopping list and a pantry. The four belong together: the plan knows the recipes, the shopping list knows the plan and what is already there, and cooking takes from the pantry what the recipe used.

## Why a web app and no native apps

A web app runs on every phone and laptop the household owns, installs to the home screen, starts without a connection and needs no app store. One code base keeps a small project maintainable.

## One container, SQLite

A household app has a handful of people writing a few rows a day. One process with one SQLite file is enough for that, is trivial to back up (one dump) and to move, and has nothing to operate besides itself.

## Households

Everything belongs to a household, not to a person: whoever leaves keeps nothing, whoever joins sees everything. Each person has their own login, so the change log can say who changed what. A person can be in several households (their own and their parents', say) and switches on the profile page. Other households are invisible: a foreign ID answers 404, not 403.

## Languages and errors with codes

The interface is German and English. The API never sends interface text: an error carries a stable code and its parameters, and the app turns them into a sentence in the person's language. The texts for every code are checked against the server by a test.

## Deleting an account

Deleting removes the login, the devices and the name. What the account entered stays in households that have other members, under an anonymous name; a household without anyone else goes with it. Where the account was the last admin of a household, the longest-standing member takes over.

## E-mail is optional

Everything works with one-time links that people pass on themselves. With a mail server set up, the same links can be mailed, a forgotten password can be reset, and addresses are confirmed before they are used.

## Links that do not leak

The token of a one-time link sits in the URL fragment (`/invite#<token>`), which browsers never send to a server: it appears in no access log and no Referer header. The server stores only its hash, and the first use wins.

## Starting without a connection

The app's files are kept by a service worker, the account and the household by the app itself, so it starts in a shop's basement. What a view needs offline is added view by view; changes made offline (the shopping list, the pantry) are queued with an Idempotency-Key, so a request whose answer got lost is never saved twice.

## Accessibility

See [accessibility.md](accessibility.md): keyboard, screen readers, contrast and text size are part of every view, and checked automatically.

## The pantry: changes, not states

A booking says what changed ("250 g taken"), never what the total is now. Changes add up in any order, so two people booking at the same time, or one of them offline for an hour, never overwrite each other and nothing needs merging. The only absolute statement is a stocktaking, and it carries the version it was made on: if anything was booked since, it is refused and shown instead of overwriting the booking it did not know about. Every change is a line in a journal that keeps what is needed to undo it, so undo works long after the fact and brings back an entry that was used up. Details in [pantry.md](pantry.md).

## Adding a recipe: save first, read through after

Until 0.9 an imported recipe opened in the form and was saved only after it had been read through: a link took the import page, a tab, the form and a button. Most imports are fine as they come, and the ones that are not are easier to judge as a recipe than as a form. So the one field on the recipes page reads a link, a text or a photo and saves the result at once. The recipe opens with what the model was unsure about on top, and the way back is as short as the way in: **Discard** deletes it without asking, because it has only just been made; **Edit** opens the form. What is sent where is said at the field itself (the server loads links; texts and photos go to the model), not on a page one has to find.

The form shows what a recipe needs (title, ingredients, portions, steps) and folds the rest away while it is empty. Saving stays at the bottom of the screen, because the ingredients and steps of a real recipe are longer than a phone.

## Four places and "More"

The plan, the recipes, the shopping list and the pantry are what a household opens every day; they are the first four tabs. Everything else (who eats with it, meals, products and units, aisles, storage places, members, data, the profile) used to sit behind the profile icon or in a corner of one of the four pages, which meant knowing where it was. Now it is one list behind a fifth tab, one tap each, and the four pages keep only what one does there: shopping for the plan, putting away, stocktaking.

## Cooking has the whole screen

While cooking nobody changes to the shopping list, and a wet thumb that hits the navigation loses the step. The cooking view therefore hides the app's bars and brings its own: the name of the recipe and "Stop" on top, Back and Next at the bottom edge, where the navigation was. It is the only view that does so; everywhere else the five places stay in reach.

## Choosing without pickers

A date field on a phone opens a picker over the sheet it sits in, and a select opens a wheel: two taps and a change of context for "tomorrow, dinner". Where the choices are few and known, they are shown as chips in one row that scrolls sideways: the next seven days, the household's meals. The date field is still there, behind "Other day". What confirms a sheet sticks to its foot, so a long list in the sheet does not push it out of sight.

## The week is suggested by rules, a model only reads the wish

Other apps hand the week to a model. Here the proposal comes from rules that can be read in a few lines and give the same week for the same kitchen: what the app knows is exact (the pantry, the dates, who is allergic to what, when a recipe was last cooked), and a rule that says "never what someone is allergic to" holds every time, while a model asked nicely holds most of the time. It also means the feature works on every instance, without a key and without a cent.

What rules cannot do is read "light and quick this week". That one step goes to a model where the instance has a key, and only that step: it answers with two lists of the household's own recipes (asked for, spoken against) and one sentence, and the rules plan with them. It never sees who eats with the household, and it cannot put a recipe on the table that the rules would not.

## One product, two word forms

"1 Apfel" and "3 Äpfel" were two products, so the pantry's apples did not cover the recipe's apple. A dictionary would settle it and would be wrong for the next household's dialect; so the app only ever joins a name with a product the household already has, by the endings of the last word, and a list of pairs that must stay apart ("Kohl" and "Kohle") is part of the tests. The product keeps the name it was first written with: nobody finds their "Erdäpfel" renamed.

## A shop is an order, not a second list

Other apps give each shop its own list or its own categories, and then milk has to be filed once per shop. Here the aisles stay the household's and a product has one aisle wherever it is bought: a shop only says in which order it walks those aisles and which of them it does not have. So adding a shop is a name and a few taps, nothing has to be sorted twice, and a household that never adds one sees no difference. The list itself does not know about shops: the choice is made on the device that stands in the shop, sorted there, and needs no connection. What the chosen shop does not sell is not hidden but set apart at the end, because a list that silently drops a line is worse than one that is a little longer.

## Regular purchases are lines, not a schedule

What a household buys every week is not planned, it is just missing again. So a regular purchase is no calendar and no reminder: on its day the same line a person would have typed goes on the list, in the name of whoever set it up, and from then on it is an ordinary line that can be changed, ticked or removed. If the product is still waiting on the list, nothing is added and the day moves on all the same; nobody wants two lines of milk because the last shopping was skipped. Counting starts when the rhythm is set, not when something was last bought: the app does not know that, and the pantry's minimum is the better tool where it does. A product with a minimum and a rhythm gets one line, whichever comes first.

## Nutrition is estimated, and says so

Other apps ask a model for the values of a recipe, or let people type them in. Here they come from the German food composition table (BLS 4.0), which is open, fits in 210 kB and needs no network: each product is one food, each line of a recipe is turned into grams, and the sum is divided by the portions. Which food a product is comes from its name where the name is a sure one (the same careful matching as for food groups: whole names, no parts of words), and the household can choose it once. What a piece weighs comes from the household's own conversions first, then from typical weights.

The estimate is honest about its limits rather than complete: an ingredient that cannot be counted is left out and named with the reason, the line says "5 of 6 ingredients counted", and salt to taste is not guessed. There are no goals and no tracking; the app is for a kitchen, not for a diet. See [Nutrition values](nutrition.md).

## A picture without a picture library

Other pantry apps show a little illustration for every food, from a library they ship or load. That is what makes a shelf readable at a glance, so the pantry has tiles; but it has no library and loads none. Every phone already carries one: emoji. The app only decides which emoji a name means, with the same care as everywhere else (whole names, never parts of words), and prefers no picture to a wrong one: a product without an honest emoji shows its first letter, and the household can choose any emoji or take a photo. The list stays, because it is where amounts and dates are read and where one tap takes something out.

## Costs come from what was paid

Apps that plan by budget bring their own prices, or a shop's. This one has neither and wants neither: it knows what the household paid, if the household says so, in the one moment that is cheap to ask: when the shopping is put away and the receipt is at hand. One optional field per line; nothing else is asked for. A product keeps only its last price, because the question it answers is "what will this cost next week", not "what did I spend last year"; the journal still has every purchase.

As with the nutrition values, the sum is honest rather than complete: it names what has no price, says how much of the recipe it covers, and stays silent until there is a price at all. There is no account of who paid what and no spending report; that is another app.

## Out of the app: a calendar, paper, a link

The plan and the recipes should not need the app to be of use to someone who does not have it open.

**The plan as a calendar** is a feed a calendar app subscribes to, written by hand in the dozen lines of iCalendar it needs. A meal has a day and a name and no time, so it is an all-day event, marked as free. A calendar app can only keep an address, so the key travels in it, against the rule that tokens stay out of addresses; the answer is a scope of its own that opens the feed and nothing else, the key kept out of the server's log, and the address taken only on this one route.

**Paper** gets the same pages with everything to tap left out, black on white whatever the device shows: the recipe for the portions chosen, the open shopping list in two columns with a ring to tick, the week as a table. The week is the one page laid out anew for printing, because on screen it folds past days away and keeps today in a card of its own.

**A recipe shared by a link** is the one thing an instance shows without a login. The link shows what one would write on a card for a friend: the recipe and its photos. What the household says about it (notes, ratings, notes from cooking, who does not eat it, what the pantry has) stays inside. The page carries the recipe as schema.org data, so the friend's recipe app, whichever it is, takes it over with its own import; two instances of this app exchange recipes that way without knowing of each other. Unlike a one-time link, this token sits in the path and is stored as it is: it has to be shown again to pass it on again, and whoever can read the table can read the recipe next to it, so a hash would protect nothing. One link per recipe; any member takes it back, and then the address is gone for good. Links are not part of the export: they belong to the instance that serves them.
