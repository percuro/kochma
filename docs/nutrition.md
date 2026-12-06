# Nutrition values

A recipe says what one portion holds: energy, fat (and how much of it saturated), carbohydrate (and how much of it sugar), fibre, protein and salt, the eight values of a food label. Nobody types them in. They are estimated from the ingredients with the German food composition table, and the recipe says how complete the estimate is.

There are no daily goals and nothing is tracked per person. The values answer "what is in this?", not "what did I eat?".

## Where the values come from

The app ships an extract of the **Bundeslebensmittelschlüssel (BLS) 4.0**, the German food composition table: 7,140 foods with eight values per 100 g of the edible part, with German and English names. Nothing is looked up on the network, and no model is asked.

> Max Rubner-Institut (2025): Bundeslebensmittelschlüssel (BLS), Version 4.0 – Deutsche Nährstoffdatenbank. Karlsruhe. DOI: 10.25826/Data20251217-134202-0. Licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Source: <https://blsdb.de>

What the extract changes, as the licence asks to be said:

- Of the table's 138 components it keeps eight (energy in kcal, protein, fat, saturated fatty acids, available carbohydrate, sugars, dietary fibre, salt), rounded to two decimals, energy to whole kilocalories.
- Traces and amounts below the limit of detection (`TR`, `<LOD`, `<LOQ`) are written as 0; a value the table does not have (`-`) stays empty and counts as 0 in a sum.
- One correction from the publisher's own errata (August 2026, section 3) is applied: in version 4.0 the energy of 411 foods counts their oligosaccharides twice. The extract takes those 2 kcal per gram off again, as version 4.1 is announced to do.

The extract is `backend/app/data/bls.tsv.gz` (about 210 kB), built by `tools/bls/build.py` from the table's Excel file; see [Development](development.md#the-food-composition-table). The app and its authors are not affiliated with the Max Rubner-Institut.

## Which food a product is

Every product of a household (what recipes, the list and the pantry name) can be one food of the table.

- **From the name, without doing anything.** The app carries a list of about 250 foods a kitchen names, in German and English: "Zwiebel", "onions", "Erdäpfel", "Schlagobers". A product whose name is on it is that food. Names are matched whole, in the singular or the plural, and a few describing words in front are left out ("rote Zwiebel", "frische Petersilie", "large eggs"). Parts of words never match: "Zwiebelkuchen" is not an onion. Words that change the food are not left out: "getrocknete Pilze" are not mushrooms.
- **Chosen by the household.** Under More → Products and units, open a product and choose "Choose a food": search the table, tap the food. Or say that the product **counts as nothing** (a spice, water), or that it has **no values**. "From the name again" hands it back.

Spices, herbs by the pinch, water and vegetable stock count as nothing from the start. The filter "Without nutrition" on the products page lists what is used in a recipe and is no food yet.

A food taken from the name is a guess that improves when the list does: nothing is stored until the household chooses.

## How a line becomes grams

The table speaks of 100 g; a recipe says "2 onions" and "1 tbsp oil". Each line is turned into grams, in this order:

1. **A weight** is taken as it is (g, kg, oz, lb).
2. **What the household said about the product:** its own conversions on the product's pantry page ("1 pack = 250 g", "1 piece = 60 g"). They are the same conversions the pantry uses.
3. **A typical weight** from the app's list: a medium onion is 100 g, an egg 55 g, a clove of garlic 3 g, a bunch of parsley 30 g. A pinch of anything is 0.4 g.
4. **A volume** by the food's density: a tablespoon (15 ml) of oil is 13.8 g, a cup of flour 144 g.

Typical weights belong to the name: a product keeps them while it is the food its name says. A product you gave another food is weighed by its weight units and your own conversions only.

## What is left out

A sum that silently skips ingredients would look better than it is. So the line under the ingredients says how many ingredients went in ("5 of 6 ingredients counted"), and behind it each one that did not is named with the reason:

- **no food chosen:** the product is not on the list and nobody chose a food, with a link to the products;
- **no amount:** "sugar" without a number;
- **weight of the unit unknown:** "1 tub of flour", with a link to the product's conversions.

Salt and pepper without an amount are seasoned to taste: they are named, not counted and not missed. The salt value is therefore the salt of the ingredients, without what goes in at the end.

The whole result is marked as estimated whenever a food came from a name or a weight was a typical one, which is nearly always. Expect it to be near a careful calculation, not equal to it: the table holds raw foods, the pan adds and removes water, and your onion is not the table's.

## For other apps

`GET /api/v1/groups/{id}/recipes/{id}/nutrition` gives the values of a portion and how each line was counted; `GET …/nutrition/foods?q=` searches the table; `PUT …/products/{id}/nutrition` chooses a food. All three are internal: they may change between versions. The household export carries what the household chose for a product (`nutrition_set`, `nutrition_code`; new, optional); foods taken from names are not exported, the importing instance takes them from the names again.
