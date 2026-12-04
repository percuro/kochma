# The meal plan

What the household eats when, planned from its recipes and from what is in the pantry. The plan reads the pantry and the shopping list but changes neither by itself: cooking books out, a button puts what is missing on the list.

## The week

- **Days and meals:** a week runs from Monday to Sunday. Each household sets its own meals of the day and their order; a new household starts with breakfast, a morning snack, lunch, an afternoon snack and dinner (households from before 0.8.0-rc.2 got breakfast and the two snacks added with the update, unless they had a meal of that kind already). Removing a meal keeps what was planned for it on its day.
- **What a meal is:** each meal is breakfast, a main meal, a snack or something else. When a recipe is planned for it, the recipes that suit it come first (a recipe says which meals it suits in its form: breakfast, main meal, snack; one that says nothing counts as a main meal). When none of the household's recipes suits breakfast or a snack yet, the plan links to the catalogue's ideas for it.
- **What goes in:** a recipe for some portions, leftovers from the pantry, something from the pantry as it is (an apple, 150 g yoghurt; see below), or a free entry ("eating out", "sandwiches"). Tap the plus of a day to plan it: it opens the first meal of the day that has nothing planned yet, and for a snack the pantry; tap an entry to cook it, open the recipe, change the portions, move it to another day or meal, mark it eaten or take it off. A recipe can also be planned from its own page.
- **Today:** the card on top shows the next meal of today that is not eaten yet, with the way into cooking mode.
- **Days that are over:** in the current week the days before today fold into one line ("Show past days · Mon–Thu · 4 entries"), so the week starts at today; a tap unfolds them, and they unfold by themselves while an entry is dragged.
- **What is missing:** each planned recipe says how many of its ingredients the pantry lacks for the planned portions ("2 missing") or that everything is there. Only products the pantry keeps count of are judged; one it was never told about makes no claim either way.
- **Use up soon:** beside the week, what runs out within three days or is past its date, and which planned meal of the coming days uses it.

## What can I cook?

Every recipe ranked by the pantry: what suits everyone who eats with the household comes first (a recipe someone is allergic to comes last, one someone does not like a little further back; see [Who eats with us](tastes.md)), then nothing missing, then little missing. Among equals, the recipe that uses up something running out soon comes first, then the one not cooked for longest. The plan's "plan a recipe" list is in this order, and the recipe list has the filter "cookable from the pantry".

## Shopping for the plan

"Shop" on the plan chooses days (today until the end of the week to start with) and lists what the planned recipes need, added up per product and converted where the units allow, minus what is in the pantry and minus what is on the shopping list already (still to buy, or bought and not put away yet). Each line can be left out or its amount changed. The recipes put on the list are marked and not offered again; changing the portions of an entry offers it again.

Products the pantry does not keep count of are listed in full ("pantry unknown"). Salt and other things kept as there or not are only listed when they are not there.

## Something from the pantry

A snack is mostly not a recipe: an apple, a yoghurt, a handful of nuts. "From the pantry" plans a product of the household with an amount (in pieces or any unit; empty means "some"). The entry says when the pantry has not enough of it. Marking it eaten books the amount out of the pantry (in the product's unit where it converts; nothing for "some" or for a product the pantry does not keep count of) and takes it back when undone. Shopping for the plan counts it like an ingredient, and "for tomorrow" names it when it is missing.

## Cooking from the plan, and leftovers

Cooking from the plan marks the entry eaten. At "done" in cooking mode, besides what the recipe used, the portions left over can be given: they go into the pantry as leftovers of the recipe (counted in portions, in the fridge, keeping for three days unless the product's settings say otherwise). Undoing the cooking takes back both what it took and what it left.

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

## Without a connection

The weeks that were opened can be read without a connection. Changing the plan needs one; cooking from it does not (it waits on the device like every booking of the pantry).

## What it keeps

The household export holds the meals with their kind and every entry of the plan, with what is cooked ahead for which meal and the amount of something from the pantry.
