# Who eats with us

Who a household cooks for, and what each of them does not like or must not eat. It never hides or forbids a recipe: it says whom a recipe does not suit, puts such recipes further back when the app suggests what to cook, and asks before one that someone is allergic to is planned.

## The people

- **Members** eat with their household from the day they join, under their account's name. Someone who leaves no longer counts; coming back, what they avoid is still there.
- **People without a login** (children, a partner who does not use the app) are added by name under Household → Who eats with us. Every member can add, rename and remove them and say what they avoid.

## What someone avoids

For each person, on two levels: **does not like** and **allergy** (must not eat it).

- **Food groups:** the 14 allergens that must be declared in the EU (gluten, crustaceans, eggs, fish, peanuts, soy, milk, tree nuts, celery, mustard, sesame, sulphites, lupin, molluscs), and what is often not liked or not eaten: meat (with pork, beef, lamb, poultry and offal), mushrooms, onions, garlic, coriander, olives, chili, alcohol. "Vegetarian" marks meat, fish, crustaceans and molluscs at once.
- **Single products**, for what no group covers ("cucumber"): picked from the household's products, or typed by hand; a name the household has no product for yet becomes one, as on the shopping list.

A product someone avoids counts in a recipe line that is that product, and in a line whose name says it is: its name as whole words of the line's ("Champignons" in "braune Champignons", "Öl" in "Öl für die Pfanne"), or the line's product and note together ("Öl zum Braten" in "2 EL Öl (zum Braten)"). Parts of compound words do not count: "Öl" does not mark "Olivenöl" or "Rapsöl", "Lauch" not "Schnittlauch". For a whole kind of food, a group is the better choice.

## Which products belong to which group

The app suggests a product's groups from its name, in German and English: "Champignons" are mushrooms, "Räucherlachs" fish, "Weizenmehl" gluten, "Schweinefleisch" meat and pork. It reads words, not letters that happen to be in one:

- **What a word is, not what it contains:** "Kidneybohnen" are not offal, "Fleischtomaten" and "Kokosmilch" neither meat nor milk, "minced garlic" is not mince, "Erdbeeren" are not beer and "Schafskäse" is milk, not lamb.
- **What stands in for something is not that thing:** a name that says vegan, vegetarian, plant-based, meatless or substitute ("veganes Hack", "Veggie-Würstchen", "Tofu-Schnitzel") is never meat, fish, crustaceans or molluscs; a vegan or plant-based one is not milk or eggs either. It still is what it is made of: soy, gluten, nuts.
- **Seasonings are not what they are for:** "Hähnchengewürz" and "poultry seasoning" are not poultry.
- **"This or that" counts as both:** "Butter oder Margarine" is milk; "Sojagranulat oder veganes Hack" is soy and nothing else. A line that names something else with an amount of its own ("150 g Sojagranulat oder 500 g veganes Hack") keeps the second as a note, so the product is the first.

The same holds for single products: someone who avoids "Hackfleisch" is not shown "veganes Hackfleisch"; someone who avoids the vegan one is.

Where an allergy is concerned the suggestion leans towards a group: better warned once too often than once too rarely. It can still be wrong, so **every product in a recipe's notice can be tapped**: "counts as" shows its groups and changes them, for every recipe of the household. The same is under Household → Products and units. A product changed by hand keeps its groups; "suggest again" goes back to the name.

The rules are checked against a list of about a thousand names with the groups they must have (`backend/tests/data/food_groups.tsv`); `python -m app.cli.food_groups names.txt` lists what a file of names would be sorted into.

## Where it shows

- **A recipe** says on top whom it does not suit and why ("Emma cannot eat: walnuts (tree nuts)"; an allergy is marked by a sign and in bold, not only in colour), and the ingredient lines say who avoids them.
- **The list of recipes** marks such recipes ("not for Emma"); the filter "suits everyone" leaves them out.
- **What can I cook?** and the plan's list of recipes put recipes someone is allergic to last and those someone does not like further back, the more people the further.
- **Planning** a recipe someone is allergic to shows why, and the button says "plan anyway".

## Privacy

Allergies are health data. They are visible only to the members of the household, are part of the household's export (people without a login come along when a household is imported on another instance; the members' own entries stay behind, like ratings), are listed in a member's own data download, and are deleted with the account.
