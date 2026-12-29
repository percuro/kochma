# The pantry

What a household has, where, how much and until when, so that the shopping list and the recipes can know about it. It is only as exact as the bookings in it; the app tries to make booking cost almost nothing.

Not every household wants to keep count: a new one starts without the pantry, and an admin switches it on under More → *Pantry, costs, nutrition*. Switched off, its pages, the hints in recipes and plan and the bookings are gone from the app for everyone in the household; what was entered stays, is part of the export and is there again when it is switched on. Prices and the budget have a switch of their own, and so have the [nutrition values](nutrition.md).

## How it counts

- **Entries:** what was bought together is one entry, with its amount, its place (fridge, freezer, cupboard: the household sets its own places and their order) and its best-before date. Two packs of milk bought on different days are two entries with two dates.
- **One unit per product:** the pantry counts a product in one unit, set by the first time it is booked in. Mass is counted in grams and volume in millilitres whatever it was bought in (a kilogram of flour is 1000 g, shown as 1 kg); anything else in its own unit (packs, jars) or in pieces.
- **Exact amounts:** amounts are fractions, never rounded on the way. Three times a third of a pack is one pack; 1/2 cup scaled to six portions from four is 3/4 cup.
- **Own units of a product:** "1 pack of butter = 250 g", "1 tablespoon of flour = 10 g", "1 l of milk = 1030 g". When something is booked in a unit the pantry cannot convert yet, the app asks once and keeps the answer. Own units also let the shopping list add "1 pack of butter" and "100 g of butter" into one line. They also weigh a recipe's ingredients for its [nutrition values](nutrition.md), before the app's typical weights.
- **Only there or not:** salt, oil and spices nobody weighs can be kept without amounts: they are there until someone says they are used up.
- **Not in the pantry:** a product can be left out for good (water, ice cubes); it is never offered for the pantry again.

## Booking

- **In:** type a line as on the shopping list ("500 g Mehl"), or put the shopping away: after the shop, the ticked lines are offered with amount, place and a suggested date, and each can be skipped or left out for good.
- **Out:** the minus next to a product takes an amount, everything, or marks it spoiled. Taking takes the opened entry first, then the one that runs out first. More than is there is never booked: what was there is taken, and the app says how much was missing.
- **Cooking:** "done" in cooking mode offers what the recipe used for the portions cooked, each line to untick or change, and books it as one step. Portions left over go in as the recipe's leftovers, in the fridge for three days; some of them can go straight into the freezer, where they keep 90 days ([cooking ahead](meal-plan.md#cooking-ahead-meal-prep) proposes how many).
- **Moving and opening:** an entry can move to another place (into the freezer notes the day), get another date, or be marked opened.
- **Stocktaking:** per place or for everything, enter what is really there; the difference is booked.
- **Undo:** everything one action booked (a whole shopping trip put away, a recipe cooked) is undone in one step, also after a while from the product's history. A used-up entry comes back with its place and date.

## Barcodes

The scan button next to "book in" opens the camera (or a field for the number under the barcode). A code the household knows books its pack in at once: how many packs, place and date as usual, and the booking waits on the device like any other when there is no connection. A new code is taught once: which product it is (best as the recipes call it, "butter" rather than the brand) and what one pack holds ("250 g", "1 l", "6"); Open Food Facts suggests name and pack size where the instance allows it. A product's page lists its codes, each can be removed. On the shopping list, scanning a known code puts the product on the list. See [Barcodes](configuration.md#barcodes) for what is sent where.

## Products and units

The household's products and units are kept in order under More → Products and units:

- **Products:** rename one, set its aisle, merge two names for the same thing ("Erdäpfel" and "Kartoffeln": recipes, the list, the pantry, barcodes and what someone avoids use the remaining one), or delete one nothing uses. Each product belongs to food groups for [dislikes and allergies](tastes.md); the app suggests them from the name until someone says otherwise. Leftovers belong to their recipe and are not renamed, merged or deleted by hand.
- **One apple, three apples:** a line that names a product of the household in the other number means that product: "3 Äpfel" on the list is the "Apfel" of a recipe, and the pantry's "Eier" cover "1 Ei". The product keeps the name it was first written with and learns the other form when a line uses it; from then on a line shows the form that suits its amount ("1 Apfel", "2 Äpfel", "500 g Äpfel"). Only the last word changes ("rote Zwiebel", "rote Zwiebeln"), by the usual endings of German and English with an umlaut where German has one; a stem of fewer than three letters takes none ("Öl" is not "Öle"), and pairs that fit an ending and are two things stay two ("Kohl" and "Kohle", "Topf" and "Topfen"). Nothing is guessed about a name the household has not written: there is no dictionary behind it. Two products from before that are such a pair are marked in the list ("Twice"), and one tap merges them.
- **Units:** add one of the household's own (a counting one such as "scoop/scoops", or one with a size in grams or millilitres such as "mug = 250 ml"), rename one or give it a plural (lines then find it by both), delete one nothing uses, or merge two counting units that mean the same ("pc" into "piece"). Units of weight and volume are not merged: they convert by themselves. A unit of the app's own that is renamed is still found by its usual spellings ("EL", "tbsp").

## List or tiles

The pantry shows as a list (with dates, the gauge and a button to take something out in each line) or as tiles: a picture, the name and the amount of each product, three in a row on a phone, grouped by place like the list. The switch is at the top; each device remembers its choice. A tile says when its product runs out within a week and marks what is urgent; a tap opens the product.

A product's picture is, in this order:

- **a photo of your own**, taken or chosen on the product's page under "Picture" (stored like the photos of recipes: made smaller, without the position data of the phone);
- **an emoji you chose** there, from a palette or typed from the emoji keyboard;
- **the emoji of its name:** about 180 foods the app knows by name ("Butter", "Erdäpfel", "potatoes") have one, found by the whole name in the singular or the plural, never by parts of words ("Butterkekse" is no butter). A food without an emoji that honestly is it (oil, leek, plums) has none;
- **its first letter** on a colour of its own.

Nothing is loaded from anywhere for this, and the pictures work without a connection (a photo the device has not kept gives way to the emoji).

## Minimum and running out

A product with a minimum goes on the shopping list by itself when it falls below it, once (not again while it is still on the list). What is bought in a rhythm whatever the pantry says (bread every week) is set under More → "Bought regularly" or on a line of the list: it goes on the list on its day, also once. The pantry page says what runs out within three days or is past its date.

## Prices and costs

A product has one price: the last one, as "what was paid for how much" (€ 1.29 for 1 kg). It comes from two places:

- **Putting the shopping away:** each line has a field for what was paid. Leave it empty and nothing changes; fill it and the price stays with the booking in the journal and becomes the product's price. Undoing the booking takes the price back to the one before.
- **The product's page:** say the price by hand, for an amount in any unit the product converts from ("€ 2.49 for 250 g", "€ 3.49 for 10 pieces"), or forget it.

From the prices the app works out, without looking anything up anywhere:

- **A recipe:** under the ingredients, what a portion costs; unfolded, what the whole recipe costs and which ingredients have no price yet. An ingredient is converted into the unit the product is counted in by the household's own conversions first; where there is none, by what a piece or a spoonful of the food typically weighs (the list behind the [nutrition values](nutrition.md)), and the line then says that it is estimated. An ingredient without an amount (salt to taste), a spice, water, and a pinch or a teaspoon of anything without a price are neither counted nor missed.
- **The week:** on the plan, the recipes of the week for the portions planned (a recipe cooked ahead counts on the day it is cooked, with all its portions) and what is planned from the pantry with an amount. Leftovers cost nothing: they were paid for when they were cooked. With a weekly budget (Household → *Weekly budget*) the line says "about € 62 of € 90", and when the week is over it.
- **The shopping list:** what the open lines will cost. A line with an amount costs its share of the last price (shops sell packs, so the till may say more); a line without an amount counts as what was bought last time.
- **Suggesting a week:** with "Plan cheaply", recipes whose portion costs less than the household's recipes usually do (the median of those with prices) move forward and dearer ones back.

Everything here is an estimate from the last price of each product, and says how much of it is known ("5 of 6 ingredients with a price"). Costs are only mentioned once the household has a price for anything. Money is kept in whole hundredths of the household's currency; changing the currency changes the sign, not the numbers.

## Without a connection

Bookings wait on the device like changes to the shopping list and are sent when there is a connection again; a booking sent twice because an answer got lost is booked once. Buying and using add up in any order, so a late booking still counts. A stocktaking states an absolute amount: if someone booked the product in between, the count is not taken over silently but shown, to be confirmed or made again.

## What it keeps

The history of every booking (who, when, how much, from which recipe) is part of the household's export, together with the places, the entries, the own units, the barcodes, the prices (each product's last one and what was paid with each booking) and each product's chosen emoji. A product's own photo is in `photos.zip` beside the recipes' photos.
