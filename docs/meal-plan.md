# The meal plan

What the household eats when, planned from its recipes and from what is in the pantry. The plan reads the pantry and the shopping list but changes neither by itself: cooking books out, a button puts what is missing on the list.

## The week

- **Days and meals:** a week runs from Monday to Sunday. Each household sets its own meals of the day and their order; a new household starts with breakfast, a morning snack, lunch, an afternoon snack and dinner (households from before 0.8.0-rc.2 got breakfast and the two snacks added with the update, unless they had a meal of that kind already). Removing a meal keeps what was planned for it on its day.
- **What a meal is:** each meal is breakfast, a main meal, a snack or something else. When a recipe is planned for it, the recipes that suit it come first (a recipe says which meals it suits in its form: breakfast, main meal, snack; one that says nothing counts as a main meal).
- **What goes in:** a recipe for some portions, leftovers from the pantry, something from the pantry as it is (an apple, 150 g yoghurt; see below), or a free entry ("eating out", "sandwiches"). Tap the plus of a day to plan it: it opens the first meal of the day that has nothing planned yet, and for a snack the pantry; tap an entry to cook it, open the recipe, change the portions, move it to another day or meal, mark it eaten or take it off. A recipe can also be planned from its own page.
- **Today:** the card on top shows the next meal of today that is not eaten yet, with the way into cooking mode, and the other meals of today below it. It stays there when another week is shown.
- **Days that are over:** in the current week the days before today fold into one line ("Show past days · Mon–Thu · 4 entries"), so the week starts at today; a tap unfolds them, and they unfold by themselves while an entry is dragged.
- **What is missing:** each planned recipe says how many of its ingredients the pantry lacks for the planned portions ("2 missing") or that everything is there. Only products the pantry keeps count of are judged; one it was never told about makes no claim either way.
- **Pantry for this week:** what the meals still to come need, added up over the week, against the pantry: there, not enough or missing, with the amounts. At most six lines, the missing ones first; the button leads to [shopping for the plan](#shopping-for-the-plan). What the pantry keeps no count of is only counted, not judged. Needs a connection.
- **Use up soon:** beside the week, what runs out within three days or is past its date, and which planned meal of the coming days uses it.

## What can I cook?

Every recipe ranked by the pantry: what suits everyone who eats with the household comes first (a recipe someone is allergic to comes last, one someone does not like a little further back; see [Who eats with us](tastes.md)), then nothing missing, then little missing. Among equals, the recipe that uses up something running out soon comes first, then the one not cooked for longest. The plan's "plan a recipe" list is in this order, and the recipe list has the filter "cookable from the pantry".

## Suggest a week

"Suggest" on the plan fills the free meals of the week shown (from today on) with a recipe each, for the meals of the day you choose; dinner to start with, and the device remembers the choice. Nothing is saved until you take the week over: before that, any recipe can be swapped for another one or its day left free. What is planned already stays, whatever it is.

The choice follows fixed rules, the same every time, and needs no model:

- **Never:** a recipe someone who eats with the household is allergic to, one planned already between the first and the last day, the same recipe twice, and a recipe that does not suit the meal (a recipe that names no meals counts as a main meal).
- **Forward:** what uses up something that runs out soon (early in the week, and each such product once), what the pantry covers entirely, what the household rated well, what was never cooked or not for a long time, and on Monday to Friday what takes half an hour at most.
- **Back:** what was cooked or is planned within the last two weeks (the nearer, the further back; with few recipes it still comes rather than leaving a day empty), what somebody does not like, what takes more than an hour on a working day, and a recipe that shares its tags with the day before or after.

With **Plan cheaply** (offered once the household has prices, see [Prices and costs](pantry.md#prices-and-costs)) the price of a portion counts as well: what costs less than the household's recipes usually do moves forward, what costs more moves back, and a recipe without prices stays where it is.

Each proposed recipe says what spoke for it ("uses up spinach · last cooked 5 weeks ago · suits everyone"). The pantry is judged as it is today: two recipes of the week may count on the same eggs, and shopping for the plan adds up what is really needed. When fewer recipes suit than there are meals, the rest stays open and the sheet says so.

**A wish in words** (only on an instance with a key for the Anthropic API): "light and quick this week", "no meat", "something with the pumpkin". A model reads the wish against the household's recipes and names which of them the wish asks for and which it speaks against; the rules above then choose as always, with those moved forward and these left out. It does not plan, and it cannot overrule an allergy. What it understood stands above the proposal in one sentence. What goes to Anthropic, and what it costs: [A wish for the week](configuration.md#a-wish-for-the-week).

**Repeat a week:** the same sheet offers the four weeks before the one shown. The recipes of the chosen week come on their weekdays and in their meals, with the portions they had, where that meal is still free. Leftovers, free entries and things from the pantry are not repeated.

## Shopping for the plan

"Shop" on the plan chooses days (today until the end of the week to start with) and lists what the planned recipes need, added up per product and converted where the units allow, minus what is in the pantry and minus what is on the shopping list already (still to buy, or bought and not put away yet). Each line can be left out or its amount changed. The recipes put on the list are marked and not offered again; changing the portions of an entry offers it again.

Products the pantry does not keep count of are listed in full ("pantry unknown"). Salt and other things kept as there or not are only listed when they are not there.

## Something from the pantry

A snack is mostly not a recipe: an apple, a yoghurt, a handful of nuts. "From the pantry" plans a product of the household with an amount (in pieces or any unit; empty means "some"). The entry says when the pantry has not enough of it. Marking it eaten books the amount out of the pantry (in the product's unit where it converts; nothing for "some" or for a product the pantry does not keep count of) and takes it back when undone. Shopping for the plan counts it like an ingredient, and "for tomorrow" names it when it is missing.

## Cooking from the plan, and leftovers

Cooking from the plan marks the entry eaten. At "done" in cooking mode, besides what the recipe used, the portions left over can be given: they go into the pantry as leftovers of the recipe (counted in portions, in the fridge, keeping for three days unless the product's settings say otherwise). Undoing the cooking takes back both what it took and what it left.

At "done" there is also a line for next time ("less salt", "ten minutes longer"). The note stays with the recipe, the latest on top with who cooked and when, and cooking mode shows the last one before the first step. A note can be removed on the recipe page; that the recipe was cooked that day stays.

Leftovers can be planned like a recipe ("Leftovers: pumpkin risotto", tomorrow's lunch). Marking them eaten takes the planned portions out of the pantry. Leftovers are not a product to type or to buy: a typed line never means them, and they never go on the shopping list.

## Cooking ahead (meal prep)

A planned recipe can be cooked on one day for later meals: tap it and choose "cook ahead …", then the meals after it (later meals of the same day and the seven days after), with the portions for each, and how many more portions go into the freezer. The entry keeps the portions for its own meal and grows by everything cooked ahead ("cooked ahead for Wed, Thu"); the later meals are leftovers of the recipe ("cooked on Sun", "cooked ahead on Sun" once it is done).

- **Shopping** counts the day it is cooked, for all its portions; the later meals buy nothing.
- **Cooking mode** proposes to keep the portions of the later meals and the frozen ones as leftovers. Portions for a meal further away than leftovers keep in the fridge (three days unless the leftovers' settings say otherwise) go into the freezer, with those frozen on purpose. Frozen leftovers keep 90 days. Without a place marked as freezer, everything stays in the fridge.
- **Eating** a later meal takes its portions out of the pantry, as with any leftovers.
- **The order holds:** the cooking cannot move behind one of its meals, nor a meal before the cooking; the cooking cannot have fewer portions than it is cooked ahead for. Taking the cooking off the plan takes its meals along.
- **Reminders:** the evening before, "for tomorrow" says how many portions to cook ahead, and for a meal of tomorrow whose leftovers are only in the freezer, to take them out.

Choosing again replaces the meals (those eaten already stay); "do not cook ahead" makes it a plain entry again.

## For tomorrow

Under today's card the plan says what to do today for tomorrow's recipes: how many portions to cook ahead, what to take out of the freezer (also leftovers planned for tomorrow that are only in the freezer) (an ingredient that is only there in a place marked as freezer, or not enough of it elsewhere), the recipe's own note for the day before (a field of the recipe, "soak the beans overnight"), and what is missing and not on the shopping list yet, with a way to shop for tomorrow. The same comes as an evening reminder to whoever switched it on in the profile; see [Web Push](configuration.md#web-push).

## In a calendar and on paper

The plan can be subscribed to in a calendar app, where each meal is an all-day event; see [The plan in a calendar](api.md#the-plan-in-a-calendar). "Print" under the week prints it as a table with a line per day, for the fridge door; empty days stay empty to write on.

## Without a connection

The weeks that were opened can be read without a connection. Changing the plan needs one; cooking from it does not (it waits on the device like every booking of the pantry).

## What it keeps

The household export holds the meals with their kind and every entry of the plan, with what is cooked ahead for which meal and the amount of something from the pantry, and the notes from cooking with the day each was written. A proposal is not kept: it is worked out when asked for.
