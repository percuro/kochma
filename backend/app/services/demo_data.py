"""The sample household of DEMO_MODE (app/services/demo_service.py), once in German and once in English.

The recipes are written for the demo and dedicated to the public domain (CC0). Days are counted
from today: 0 is today, -1 yesterday. Lines are typed as a person would type them; the app takes
them apart like any other.
"""

from dataclasses import dataclass, field


@dataclass(frozen=True)
class DemoRecipe:
    key: str
    title: str
    description: str
    servings: int
    prep_minutes: int | None
    cook_minutes: int | None
    meals: tuple[str, ...]
    tags: tuple[str, ...]
    ingredients: tuple[str, ...]
    steps: tuple[str, ...]
    prep_ahead: str | None = None


@dataclass(frozen=True)
class DemoPlanned:
    day: int
    meal: str  # breakfast, snack (the first snack of the day) or main (the evening meal)
    recipe: str | None = None
    leftovers_of: str | None = None
    product: str | None = None
    amount: str | None = None
    note: str | None = None
    done: bool = False


@dataclass(frozen=True)
class DemoBought:
    line: str
    best_before: int | None = None
    location: int | None = None  # position of a storage place of the household (0: fridge)
    price: int | None = None  # what was paid for the line, in hundredths


@dataclass(frozen=True)
class DemoCooked:
    recipe: str
    day: int
    leftovers: int = 0
    planned: bool = False
    # What the cook wrote down for next time
    note: str | None = None


@dataclass(frozen=True)
class DemoHousehold:
    language: str
    name: str
    display_name: str
    recipes: tuple[DemoRecipe, ...]
    pantry: tuple[DemoBought, ...]
    # Lines of the shopping list with the position of their product's aisle (unit_catalog.AISLES)
    shopping: tuple[tuple[str, int], ...]
    ticked: tuple[tuple[str, int], ...]
    # Shops: the name and the aisles it has (their positions) in the order of its way; none named
    # means the household's order with every aisle
    stores: tuple[tuple[str, tuple[int, ...]], ...]
    # Lines of the list above that are bought regularly, with the days between
    staples: tuple[tuple[str, int], ...]
    # Who eats with the household without a login, and the food groups they avoid
    eaters: tuple[tuple[str, tuple[tuple[str, str], ...]], ...]
    plan: tuple[DemoPlanned, ...]
    cooked: tuple[DemoCooked, ...]
    ratings: dict[str, int] = field(default_factory=dict)
    # What things that are not in the pantry cost: a line and its price in hundredths
    prices: tuple[tuple[str, int], ...] = ()
    weekly_budget: int | None = None


GERMAN = DemoHousehold(
    language="de",
    name="Familie Beispiel",
    display_name="Demo",
    recipes=(
        DemoRecipe(
            key="goulash",
            title="Rindsgulasch",
            description="Viel Zwiebel, langsam geschmort. Schmeckt am zweiten Tag noch besser.",
            servings=4,
            prep_minutes=20,
            cook_minutes=150,
            meals=("main",),
            tags=("Fleisch", "Schmoren"),
            ingredients=(
                "1 kg Rindfleisch, Wadschinken, in Würfeln",
                "750 g Zwiebeln, fein geschnitten",
                "3 EL Schmalz",
                "3 EL Paprikapulver, edelsüß",
                "1 EL Tomatenmark",
                "2 Knoblauchzehen",
                "1 TL Kümmel, gemahlen",
                "1 TL Majoran",
                "1 EL Essig",
                "Salz",
            ),
            steps=(
                "Die Zwiebeln im Schmalz bei mittlerer Hitze 20 Minuten goldbraun rösten.",
                "Paprikapulver und Tomatenmark einrühren, sofort mit Essig und einem Schuss Wasser ablöschen.",
                "Fleisch, Knoblauch, Kümmel und Majoran dazugeben, salzen und knapp mit Wasser bedecken.",
                "Zugedeckt 2 bis 2½ Stunden leise schmoren, bis das Fleisch weich ist. Ab und zu umrühren.",
            ),
        ),
        DemoRecipe(
            key="dal",
            title="Rotes Linsen-Dal",
            description="Schnell, sättigend und ganz ohne tierische Zutaten.",
            servings=4,
            prep_minutes=10,
            cook_minutes=25,
            meals=("main",),
            tags=("vegan", "schnell"),
            ingredients=(
                "300 g rote Linsen",
                "2 Zwiebeln, gewürfelt",
                "2 Knoblauchzehen",
                "1 Stück Ingwer, daumengroß",
                "2 TL Currypulver",
                "400 ml Kokosmilch",
                "400 g Tomaten aus der Dose",
                "1 Handvoll Spinat",
                "Salz",
            ),
            steps=(
                "Zwiebeln, Knoblauch und Ingwer in etwas Öl anschwitzen, Curry kurz mitrösten.",
                "Linsen, Kokosmilch, Tomaten und 500 ml Wasser dazugeben und 20 Minuten köcheln.",
                "Spinat unterrühren, salzen und mit Reis oder Fladenbrot servieren.",
            ),
        ),
        DemoRecipe(
            key="risotto",
            title="Pilzrisotto",
            description="Cremig, mit braunen Champignons und Parmesan.",
            servings=4,
            prep_minutes=10,
            cook_minutes=30,
            meals=("main",),
            tags=("vegetarisch",),
            ingredients=(
                "300 g Risottoreis",
                "400 g Champignons, in Scheiben",
                "2 Zwiebeln, fein gewürfelt",
                "1 l Gemüsebrühe, heiß",
                "100 ml Weißwein",
                "50 g Parmesan, gerieben",
                "2 EL Butter",
            ),
            steps=(
                "Champignons in einer Pfanne kräftig anbraten und beiseitestellen.",
                "Zwiebeln in einem EL Butter glasig dünsten, Reis dazugeben und kurz mitrösten.",
                "Mit Wein ablöschen, dann schöpfweise Brühe angießen und 18 Minuten rühren.",
                "Pilze, Parmesan und die restliche Butter unterziehen, 2 Minuten ruhen lassen.",
            ),
        ),
        DemoRecipe(
            key="pancakes",
            title="Palatschinken",
            description="Dünn, mit Marillenmarmelade gefüllt.",
            servings=4,
            prep_minutes=10,
            cook_minutes=20,
            meals=("main", "breakfast"),
            tags=("süß", "Kinder"),
            ingredients=(
                "200 g Mehl",
                "400 ml Milch",
                "3 Eier",
                "1 Prise Salz",
                "Butter, zum Herausbacken",
                "Marillenmarmelade",
            ),
            steps=(
                "Mehl, Milch, Eier und Salz glatt rühren und 10 Minuten quellen lassen.",
                "Wenig Butter in einer Pfanne erhitzen, eine dünne Schicht Teig eingießen, beidseitig backen.",
                "Mit Marmelade bestreichen, einrollen und warm servieren.",
            ),
        ),
        DemoRecipe(
            key="oats",
            title="Overnight Oats mit Apfel",
            description="Am Abend vorbereitet, am Morgen fertig.",
            servings=2,
            prep_minutes=5,
            cook_minutes=None,
            meals=("breakfast",),
            tags=("Frühstück", "vegetarisch"),
            ingredients=(
                "100 g Haferflocken",
                "200 g Joghurt",
                "150 ml Milch",
                "2 Äpfel, gerieben",
                "1 TL Zimt",
                "1 EL Honig",
            ),
            steps=(
                "Alles verrühren, auf zwei Gläser verteilen und über Nacht in den Kühlschrank stellen.",
                "Am Morgen umrühren und nach Wunsch mit Nüssen bestreuen.",
            ),
            prep_ahead="Am Vorabend ansetzen",
        ),
        DemoRecipe(
            key="soup",
            title="Kürbiscremesuppe",
            description="Mit Hokkaido, der nicht geschält werden muss.",
            servings=4,
            prep_minutes=15,
            cook_minutes=25,
            meals=("main",),
            tags=("vegan", "Suppe"),
            ingredients=(
                "1 Hokkaidokürbis, etwa 1 kg",
                "2 Kartoffeln",
                "2 Zwiebeln",
                "1 l Gemüsebrühe",
                "200 ml Kokosmilch",
                "2 EL Kürbiskernöl",
                "Salz, Pfeffer",
            ),
            steps=(
                "Kürbis entkernen, Kartoffeln schälen, beides mit den Zwiebeln grob würfeln.",
                "In der Brühe 20 Minuten weich kochen.",
                "Kokosmilch dazugeben, fein pürieren, abschmecken und mit Kürbiskernöl servieren.",
            ),
        ),
        DemoRecipe(
            key="tray",
            title="Ofengemüse mit Feta",
            description="Ein Blech, wenig Abwasch.",
            servings=3,
            prep_minutes=15,
            cook_minutes=35,
            meals=("main",),
            tags=("vegetarisch", "Ofen"),
            ingredients=(
                "500 g Kartoffeln",
                "2 Paprika",
                "1 Zucchini",
                "1 rote Zwiebel",
                "200 g Feta",
                "3 EL Olivenöl",
                "1 TL Oregano",
                "Salz",
            ),
            steps=(
                "Ofen auf 200 °C Umluft vorheizen.",
                "Gemüse in Spalten schneiden, mit Öl, Oregano und Salz mischen und auf einem Blech verteilen.",
                "25 Minuten backen, Feta darüberbröseln und weitere 10 Minuten backen.",
            ),
        ),
        DemoRecipe(
            key="bread",
            title="Bananenbrot",
            description="Für die braunen Bananen vom Wochenende.",
            servings=12,
            prep_minutes=15,
            cook_minutes=55,
            meals=("snack",),
            tags=("backen", "süß"),
            ingredients=(
                "3 Bananen, sehr reif",
                "80 g Butter, geschmolzen",
                "100 g Zucker",
                "2 Eier",
                "250 g Mehl",
                "1 TL Natron",
                "1 Prise Salz",
            ),
            steps=(
                "Ofen auf 175 °C vorheizen und eine Kastenform einfetten.",
                "Bananen zerdrücken, mit Butter, Zucker und Ei verrühren.",
                "Mehl, Natron und Salz unterheben, in die Form füllen und 55 Minuten backen.",
            ),
        ),
    ),
    pantry=(
        DemoBought("1 kg Mehl", price=129, best_before=180),
        DemoBought("6 Eier", price=249, best_before=12, location=0),
        DemoBought("1 l Milch", price=149, best_before=1, location=0),
        DemoBought("250 g Butter", price=249, best_before=20, location=0),
        DemoBought("200 g Feta", price=199, best_before=0, location=0),
        DemoBought("4 Äpfel", price=160, best_before=14),
        DemoBought("1,5 kg Kartoffeln", price=249, best_before=30),
        DemoBought("500 g rote Linsen", price=229, best_before=300),
        DemoBought("400 ml Kokosmilch", price=149, best_before=200),
        DemoBought("1 kg Zwiebeln", price=149, best_before=40),
        DemoBought("500 g Haferflocken", price=99, best_before=150),
    ),
    shopping=(
        ("300 g Risottoreis", 5),
        ("400 g Champignons", 0),
        ("Parmesan", 2),
        ("1 Hokkaidokürbis", 0),
        ("3 Bananen", 0),
        ("Joghurt", 2),
    ),
    ticked=(("Brot", 1),),
    stores=(("Supermarkt", ()), ("Bauernmarkt", (1, 0, 2, 3))),
    staples=(("Joghurt", 7), ("Brot", 7)),
    prices=(
        ("1 kg Rindfleisch", 1490),
        ("500 g Risottoreis", 249),
        ("400 g Champignons", 249),
        ("100 g Parmesan", 249),
        ("1 Hokkaidokürbis", 299),
        ("1 kg Bananen", 199),
        ("500 g Joghurt", 129),
        ("1 kg Zucker", 119),
        ("400 g Tomaten aus der Dose", 99),
        ("500 g Paprika", 249),
        ("1 Zucchini", 99),
        ("500 ml Olivenöl", 699),
        ("1 Brot", 349),
        ("10 Knoblauchzehen", 99),
        ("5 Stück Ingwer", 149),
        ("750 ml Weißwein", 499),
        ("250 ml Kürbiskernöl", 899),
        ("500 g Honig", 599),
        ("250 g Schmalz", 199),
        ("200 g Tomatenmark", 99),
        ("1 kg rote Zwiebeln", 199),
    ),
    weekly_budget=9000,
    eaters=(("Emma", (("mushrooms", "dislike"),)), ("Jonas", (("peanuts", "allergy"),))),
    plan=(
        DemoPlanned(day=-2, meal="main", recipe="pancakes", done=True),
        DemoPlanned(day=-1, meal="main", recipe="goulash", done=True),
        DemoPlanned(day=0, meal="breakfast", recipe="oats"),
        DemoPlanned(day=0, meal="snack", product="Äpfel", amount="1"),
        DemoPlanned(day=0, meal="main", recipe="dal"),
        DemoPlanned(day=1, meal="main", leftovers_of="goulash"),
        DemoPlanned(day=2, meal="main", recipe="risotto"),
        DemoPlanned(day=3, meal="snack", recipe="bread"),
        DemoPlanned(day=3, meal="main", recipe="soup"),
        DemoPlanned(day=4, meal="main", note="Essen bei Oma"),
        DemoPlanned(day=5, meal="main", recipe="tray"),
    ),
    cooked=(
        DemoCooked("dal", day=-12, note="Eine Limette mehr, dafür weniger Salz"),
        DemoCooked("tray", day=-8),
        DemoCooked("pancakes", day=-2, planned=True),
        DemoCooked("goulash", day=-1, leftovers=2, planned=True),
    ),
    ratings={"goulash": 5, "pancakes": 5, "dal": 4, "tray": 4},
)


ENGLISH = DemoHousehold(
    language="en",
    name="Sample household",
    display_name="Demo",
    recipes=(
        DemoRecipe(
            key="goulash",
            title="Beef goulash",
            description="Plenty of onions, braised slowly. Even better on the second day.",
            servings=4,
            prep_minutes=20,
            cook_minutes=150,
            meals=("main",),
            tags=("meat", "braising"),
            ingredients=(
                "1 kg stewing beef, diced",
                "750 g onions, thinly sliced",
                "3 tbsp lard",
                "3 tbsp sweet paprika",
                "1 tbsp tomato paste",
                "2 cloves garlic",
                "1 tsp ground caraway",
                "1 tsp marjoram",
                "1 tbsp vinegar",
                "salt",
            ),
            steps=(
                "Fry the onions in the lard over medium heat for 20 minutes until golden brown.",
                "Stir in the paprika and tomato paste, then add the vinegar and a splash of water at once.",
                "Add the beef, garlic, caraway and marjoram, season with salt and just cover with water.",
                "Cover and simmer gently for 2 to 2½ hours until the beef is tender, stirring now and then.",
            ),
        ),
        DemoRecipe(
            key="dal",
            title="Red lentil dal",
            description="Quick, filling and without anything from animals.",
            servings=4,
            prep_minutes=10,
            cook_minutes=25,
            meals=("main",),
            tags=("vegan", "quick"),
            ingredients=(
                "300 g red lentils",
                "2 onions, diced",
                "2 cloves garlic",
                "1 piece ginger, thumb-sized",
                "2 tsp curry powder",
                "400 ml coconut milk",
                "400 g canned tomatoes",
                "1 handful spinach",
                "salt",
            ),
            steps=(
                "Soften the onions, garlic and ginger in a little oil, then toast the curry powder briefly.",
                "Add the lentils, coconut milk, tomatoes and 500 ml water and simmer for 20 minutes.",
                "Stir in the spinach, season with salt and serve with rice or flatbread.",
            ),
        ),
        DemoRecipe(
            key="risotto",
            title="Mushroom risotto",
            description="Creamy, with chestnut mushrooms and parmesan.",
            servings=4,
            prep_minutes=10,
            cook_minutes=30,
            meals=("main",),
            tags=("vegetarian",),
            ingredients=(
                "300 g risotto rice",
                "400 g mushrooms, sliced",
                "2 onions, finely diced",
                "1 l vegetable stock, hot",
                "100 ml white wine",
                "50 g parmesan, grated",
                "2 tbsp butter",
            ),
            steps=(
                "Brown the mushrooms well in a pan and set them aside.",
                "Soften the onions in a tablespoon of butter, add the rice and toast it briefly.",
                "Add the wine, then the stock a ladle at a time, stirring for 18 minutes.",
                "Fold in the mushrooms, parmesan and the rest of the butter and rest for 2 minutes.",
            ),
        ),
        DemoRecipe(
            key="pancakes",
            title="Thin pancakes",
            description="Rolled up with apricot jam.",
            servings=4,
            prep_minutes=10,
            cook_minutes=20,
            meals=("main", "breakfast"),
            tags=("sweet", "kids"),
            ingredients=(
                "200 g flour",
                "400 ml milk",
                "3 eggs",
                "1 pinch salt",
                "butter, for frying",
                "apricot jam",
            ),
            steps=(
                "Whisk the flour, milk, eggs and salt until smooth and let the batter rest for 10 minutes.",
                "Heat a little butter in a pan, pour in a thin layer of batter and cook on both sides.",
                "Spread with jam, roll up and serve warm.",
            ),
        ),
        DemoRecipe(
            key="oats",
            title="Overnight oats with apple",
            description="Made in the evening, ready in the morning.",
            servings=2,
            prep_minutes=5,
            cook_minutes=None,
            meals=("breakfast",),
            tags=("breakfast", "vegetarian"),
            ingredients=(
                "100 g rolled oats",
                "200 g yoghurt",
                "150 ml milk",
                "2 apples, grated",
                "1 tsp cinnamon",
                "1 tbsp honey",
            ),
            steps=(
                "Stir everything together, divide between two jars and leave in the fridge overnight.",
                "Stir in the morning and top with nuts if you like.",
            ),
            prep_ahead="Make it the evening before",
        ),
        DemoRecipe(
            key="soup",
            title="Pumpkin soup",
            description="With red kuri squash, which needs no peeling.",
            servings=4,
            prep_minutes=15,
            cook_minutes=25,
            meals=("main",),
            tags=("vegan", "soup"),
            ingredients=(
                "1 red kuri squash, about 1 kg",
                "2 potatoes",
                "2 onions",
                "1 l vegetable stock",
                "200 ml coconut milk",
                "2 tbsp pumpkin seed oil",
                "salt, pepper",
            ),
            steps=(
                "Seed the squash, peel the potatoes and roughly dice both with the onions.",
                "Simmer in the stock for 20 minutes until soft.",
                "Add the coconut milk, blend until smooth, season and serve with pumpkin seed oil.",
            ),
        ),
        DemoRecipe(
            key="tray",
            title="Tray-baked vegetables with feta",
            description="One tray, little washing up.",
            servings=3,
            prep_minutes=15,
            cook_minutes=35,
            meals=("main",),
            tags=("vegetarian", "oven"),
            ingredients=(
                "500 g potatoes",
                "2 peppers",
                "1 courgette",
                "1 red onion",
                "200 g feta",
                "3 tbsp olive oil",
                "1 tsp oregano",
                "salt",
            ),
            steps=(
                "Heat the oven to 200 °C (fan).",
                "Cut the vegetables into wedges, toss with the oil, oregano and salt and spread on a tray.",
                "Bake for 25 minutes, crumble the feta over and bake for another 10 minutes.",
            ),
        ),
        DemoRecipe(
            key="bread",
            title="Banana bread",
            description="For the brown bananas of the weekend.",
            servings=12,
            prep_minutes=15,
            cook_minutes=55,
            meals=("snack",),
            tags=("baking", "sweet"),
            ingredients=(
                "3 bananas, very ripe",
                "80 g butter, melted",
                "100 g sugar",
                "2 eggs",
                "250 g flour",
                "1 tsp baking soda",
                "1 pinch salt",
            ),
            steps=(
                "Heat the oven to 175 °C and grease a loaf tin.",
                "Mash the bananas and stir in the butter, sugar and egg.",
                "Fold in the flour, baking soda and salt, fill the tin and bake for 55 minutes.",
            ),
        ),
    ),
    pantry=(
        DemoBought("1 kg flour", price=129, best_before=180),
        DemoBought("6 eggs", price=249, best_before=12, location=0),
        DemoBought("1 l milk", price=149, best_before=1, location=0),
        DemoBought("250 g butter", price=249, best_before=20, location=0),
        DemoBought("200 g feta", price=199, best_before=0, location=0),
        DemoBought("4 apples", price=160, best_before=14),
        DemoBought("1.5 kg potatoes", price=249, best_before=30),
        DemoBought("500 g red lentils", price=229, best_before=300),
        DemoBought("400 ml coconut milk", price=149, best_before=200),
        DemoBought("1 kg onions", price=149, best_before=40),
        DemoBought("500 g rolled oats", price=99, best_before=150),
    ),
    shopping=(
        ("300 g risotto rice", 5),
        ("400 g mushrooms", 0),
        ("parmesan", 2),
        ("1 red kuri squash", 0),
        ("3 bananas", 0),
        ("yoghurt", 2),
    ),
    ticked=(("bread", 1),),
    stores=(("Supermarket", ()), ("Farmers' market", (1, 0, 2, 3))),
    staples=(("yoghurt", 7), ("bread", 7)),
    prices=(
        ("1 kg stewing beef", 1490),
        ("500 g risotto rice", 249),
        ("400 g mushrooms", 249),
        ("100 g parmesan", 249),
        ("1 red kuri squash", 299),
        ("1 kg bananas", 199),
        ("500 g yoghurt", 129),
        ("1 kg sugar", 119),
        ("400 g canned tomatoes", 99),
        ("500 g peppers", 249),
        ("1 courgette", 99),
        ("500 ml olive oil", 699),
        ("1 bread", 349),
        ("10 cloves garlic", 99),
        ("5 pieces ginger", 149),
        ("750 ml white wine", 499),
        ("250 ml pumpkin seed oil", 899),
        ("500 g honey", 599),
        ("250 g lard", 199),
        ("200 g tomato paste", 99),
        ("1 kg red onions", 199),
    ),
    weekly_budget=9000,
    eaters=(("Emma", (("mushrooms", "dislike"),)), ("Jonas", (("peanuts", "allergy"),))),
    plan=(
        DemoPlanned(day=-2, meal="main", recipe="pancakes", done=True),
        DemoPlanned(day=-1, meal="main", recipe="goulash", done=True),
        DemoPlanned(day=0, meal="breakfast", recipe="oats"),
        DemoPlanned(day=0, meal="snack", product="apples", amount="1"),
        DemoPlanned(day=0, meal="main", recipe="dal"),
        DemoPlanned(day=1, meal="main", leftovers_of="goulash"),
        DemoPlanned(day=2, meal="main", recipe="risotto"),
        DemoPlanned(day=3, meal="snack", recipe="bread"),
        DemoPlanned(day=3, meal="main", recipe="soup"),
        DemoPlanned(day=4, meal="main", note="Dinner at grandma's"),
        DemoPlanned(day=5, meal="main", recipe="tray"),
    ),
    cooked=(
        DemoCooked("dal", day=-12, note="One more lime, and less salt"),
        DemoCooked("tray", day=-8),
        DemoCooked("pancakes", day=-2, planned=True),
        DemoCooked("goulash", day=-1, leftovers=2, planned=True),
    ),
    ratings={"goulash": 5, "pancakes": 5, "dal": 4, "tray": 4},
)

HOUSEHOLDS = (ENGLISH, GERMAN)
