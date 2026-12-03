"""The units the app knows by itself.

A new household gets the common ones in its language. The others are added the first time a
recipe uses them (an imported American recipe brings cups and ounces). ``aliases`` is how
recipes write a unit; they are compared in lower case and without a trailing dot.
"""

from dataclasses import dataclass
from fractions import Fraction

from app.models.product import KIND_COUNT, KIND_MASS, KIND_VOLUME


@dataclass(frozen=True)
class CatalogUnit:
    key: str
    kind: str
    # To grams (mass) or millilitres (volume); None for counting units
    factor: Fraction | None
    # language -> (name, plural or None)
    names: dict[str, tuple[str, str | None]]
    aliases: tuple[str, ...]
    seeded: bool = True

    def name(self, language: str) -> tuple[str, str | None]:
        return self.names.get(language) or self.names["en"]


def _unit(key, kind, factor, de, en, aliases, seeded=True) -> CatalogUnit:
    exact = None if factor is None else Fraction(str(factor))
    return CatalogUnit(key, kind, exact, {"de": de, "en": en}, tuple(aliases.split()), seeded)


CATALOG: tuple[CatalogUnit, ...] = (
    _unit("g", KIND_MASS, 1, ("g", None), ("g", None), "g gr gramm gram grams gramme grammes"),
    _unit("kg", KIND_MASS, 1000, ("kg", None), ("kg", None), "kg kilo kilos kilogramm kilogram kilograms"),
    _unit("mg", KIND_MASS, "0.001", ("mg", None), ("mg", None), "mg milligramm milligram milligrams", False),
    _unit("oz", KIND_MASS, "28.349523125", ("oz", None), ("oz", None), "oz ounce ounces unze unzen", False),
    _unit("lb", KIND_MASS, "453.59237", ("lb", None), ("lb", None), "lb lbs pound pounds", False),
    _unit("ml", KIND_VOLUME, 1, ("ml", None), ("ml", None), "ml milliliter millilitre milliliters millilitres"),
    _unit("cl", KIND_VOLUME, 10, ("cl", None), ("cl", None), "cl centiliter centilitre", False),
    _unit("dl", KIND_VOLUME, 100, ("dl", None), ("dl", None), "dl deziliter deciliter decilitre", False),
    _unit("l", KIND_VOLUME, 1000, ("l", None), ("l", None), "l liter litre liters litres"),
    _unit("tsp", KIND_VOLUME, 5, ("TL", None), ("tsp", None), "tl teel teelöffel tsp teaspoon teaspoons"),
    _unit(
        "tbsp",
        KIND_VOLUME,
        15,
        ("EL", None),
        ("tbsp", None),
        "el essl esslöffel tbsp tbs tablespoon tablespoons",
    ),
    _unit("cup", KIND_VOLUME, 240, ("Tasse", "Tassen"), ("cup", "cups"), "tasse tassen cup cups"),
    _unit("floz", KIND_VOLUME, "29.5735295625", ("fl oz", None), ("fl oz", None), "floz", False),
    _unit("piece", KIND_COUNT, None, ("Stück", None), ("piece", "pieces"), "stück stk st stueck piece pieces pc pcs"),
    _unit("pinch", KIND_COUNT, None, ("Prise", "Prisen"), ("pinch", "pinches"), "prise prisen pr pinch pinches"),
    _unit(
        "pack",
        KIND_COUNT,
        None,
        ("Packung", "Packungen"),
        ("pack", "packs"),
        "packung packungen pkg pck pkt pack packs package packages packet packets päckchen pckg",
    ),
    _unit("can", KIND_COUNT, None, ("Dose", "Dosen"), ("can", "cans"), "dose dosen büchse can cans tin tins"),
    _unit("jar", KIND_COUNT, None, ("Glas", "Gläser"), ("jar", "jars"), "glas gläser jar jars"),
    _unit("bunch", KIND_COUNT, None, ("Bund", None), ("bunch", "bunches"), "bund bd bunch bunches"),
    _unit("clove", KIND_COUNT, None, ("Zehe", "Zehen"), ("clove", "cloves"), "zehe zehen clove cloves"),
    _unit("slice", KIND_COUNT, None, ("Scheibe", "Scheiben"), ("slice", "slices"), "scheibe scheiben slice slices"),
    _unit(
        "bottle",
        KIND_COUNT,
        None,
        ("Flasche", "Flaschen"),
        ("bottle", "bottles"),
        "flasche flaschen fl bottle bottles",
        False,
    ),
    _unit("tub", KIND_COUNT, None, ("Becher", None), ("tub", "tubs"), "becher tub tubs", False),
    _unit("cube", KIND_COUNT, None, ("Würfel", None), ("cube", "cubes"), "würfel cube cubes", False),
    _unit("sheet", KIND_COUNT, None, ("Blatt", "Blätter"), ("sheet", "sheets"), "blatt blätter sheet sheets", False),
    _unit("sprig", KIND_COUNT, None, ("Zweig", "Zweige"), ("sprig", "sprigs"), "zweig zweige sprig sprigs", False),
    _unit(
        "stalk",
        KIND_COUNT,
        None,
        ("Stange", "Stangen"),
        ("stalk", "stalks"),
        "stange stangen stalk stalks stick sticks",
        False,
    ),
    _unit("head", KIND_COUNT, None, ("Kopf", "Köpfe"), ("head", "heads"), "kopf köpfe head heads", False),
    _unit("handful", KIND_COUNT, None, ("Handvoll", None), ("handful", "handfuls"), "handvoll handful handfuls", False),
    _unit("bag", KIND_COUNT, None, ("Beutel", None), ("bag", "bags"), "beutel bag bags", False),
    _unit("tube", KIND_COUNT, None, ("Tube", "Tuben"), ("tube", "tubes"), "tube tuben tubes", False),
    _unit(
        "dash",
        KIND_COUNT,
        None,
        ("Schuss", None),
        ("dash", "dashes"),
        "schuss spritzer dash dashes splash",
        False,
    ),
    _unit("drop", KIND_COUNT, None, ("Tropfen", None), ("drop", "drops"), "tropfen drop drops", False),
    _unit(
        "tip", KIND_COUNT, None, ("Msp.", None), ("knife tip", "knife tips"), "msp messerspitze messerspitzen", False
    ),
)

BY_KEY = {unit.key: unit for unit in CATALOG}
BY_ALIAS = {alias: unit for unit in CATALOG for alias in unit.aliases}

LANGUAGES = ("de", "en")

# The departments of a shop a new household starts with, in the order most shops have them
AISLES = {
    "de": (
        "Obst und Gemüse",
        "Brot und Gebäck",
        "Kühlregal",
        "Fleisch und Fisch",
        "Tiefkühl",
        "Nudeln, Reis, Konserven",
        "Backen und Gewürze",
        "Frühstück und Süßes",
        "Getränke",
        "Haushalt",
    ),
    "en": (
        "Fruit and vegetables",
        "Bread and bakery",
        "Chilled",
        "Meat and fish",
        "Frozen",
        "Pasta, rice, tins",
        "Baking and spices",
        "Breakfast and sweets",
        "Drinks",
        "Household",
    ),
}

# Where a new household keeps things: (name, is a freezer)
# What the leftovers of a recipe are called in the pantry
LEFTOVERS = {
    "de": "Reste: {title}",
    "en": "Leftovers: {title}",
}

# The meals a new household plans: (name, kind)
MEAL_SLOTS = {
    "de": (
        ("Frühstück", "breakfast"),
        ("Vormittagssnack", "snack"),
        ("Mittagessen", "main"),
        ("Nachmittagssnack", "snack"),
        ("Abendessen", "main"),
    ),
    "en": (
        ("Breakfast", "breakfast"),
        ("Morning snack", "snack"),
        ("Lunch", "main"),
        ("Afternoon snack", "snack"),
        ("Dinner", "main"),
    ),
}

LOCATIONS = {
    "de": (("Kühlschrank", False), ("Tiefkühler", True), ("Speis", False)),
    "en": (("Fridge", False), ("Freezer", True), ("Cupboard", False)),
}
