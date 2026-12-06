"""The food composition table the app ships, and the names a kitchen uses for its foods.

Two files in app/data:

- ``bls.tsv.gz`` is an extract of the German food composition table BLS 4.0 (Max Rubner-Institut,
  CC BY 4.0), built by tools/bls/build.py: 7,140 foods with eight values per 100 g of the edible
  part. It is read once, when a value is first asked for.
- ``nutrition_names.tsv`` is the app's own list: what a household calls a food ("Zwiebel",
  "onions") and which food of the table that is, with what a piece, a bunch or a spoonful of it
  weighs. A product whose name is in the list has values without anyone doing anything.

Names are matched the careful way, as everywhere else in the app: the whole name, in the singular
or the plural (app.services.word_forms), with a few describing words in front left out ("frische
Petersilie", "large eggs"). Parts of words never match.
"""

import gzip
import re
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

from app.services import word_forms
from app.services.ingredient_parser import name_key

DATA = Path(__file__).resolve().parents[1] / "data"

# The values of a food, in the order of the extract's columns; energy in kcal, the rest in grams
FIELDS = ("kcal", "protein", "fat", "saturated", "carbs", "sugar", "fibre", "salt")
# In place of a code: counts as nothing (water, spices)
NOTHING = "-"
# Dishes and menu components of the table (letters X and Y): found by a search, after the plain foods
_DISHES = "XY"
_WORD = re.compile(r"[^\W\d_]+")


@dataclass(frozen=True)
class Food:
    code: str
    de: str
    en: str
    # Per 100 g, in the order of FIELDS; a value the table does not have is 0
    values: tuple[float, ...]

    def name(self, language: str) -> str:
        return self.en if language == "en" and self.en else self.de


@dataclass(frozen=True)
class Known:
    """A name of the list: the food it is, and what its units weigh."""

    name: str
    code: str
    # Grams of one counting unit, by the unit's key; "piece" also for no unit
    weights: dict[str, float]
    # Grams per millilitre
    density: float | None
    # Seasoned to taste when the recipe gives no amount
    to_taste: bool


@lru_cache
def foods() -> dict[str, Food]:
    table: dict[str, Food] = {}
    with gzip.open(DATA / "bls.tsv.gz", "rt", encoding="utf-8") as lines:
        for line in lines:
            code, de, en, *values = line.rstrip("\n").split("\t")
            table[code] = Food(code, de, en, tuple(float(value) if value else 0.0 for value in values))
    return table


def food(code: str | None) -> Food | None:
    return foods().get(code) if code and code != NOTHING else None


def read_names(path: Path = DATA / "nutrition_names.tsv") -> list[tuple[list[str], str, Known]]:
    """The list as written: per line its names, the table's name it gives for reading, and the entry."""
    rows = []
    for line in path.read_text(encoding="utf-8").splitlines():
        if not line.strip() or line.startswith("#"):
            continue
        names, code, table_name, weights, density, taste = (line.split("\t") + [""] * 5)[:6]
        each = {}
        for pair in filter(None, weights.split(";")):
            unit, _, grams = pair.partition("=")
            each[unit.strip()] = float(grams)
        spelled = names.split("|")
        entry = Known(spelled[0], code, each, float(density) if density else None, taste == "taste")
        rows.append((spelled, table_name, entry))
    return rows


@lru_cache
def _names() -> tuple[dict[str, Known], dict[str, Known]]:
    """Name -> entry as written, and for the other number of each name ("zwiebeln" for "zwiebel")."""
    exact: dict[str, Known] = {}
    for spelled, _, entry in read_names():
        for name in spelled:
            exact[name_key(name)] = entry
    other: dict[str, Known] = {}
    for key, entry in exact.items():
        for plural in word_forms.plural_keys(key):
            if plural not in exact:
                other.setdefault(plural, entry)
    return exact, other


# Words in front of a name that say nothing about what the food is. Not here on purpose: what
# changes the weight or the food ("getrocknet", "geräuchert"). Colours are here because the names
# they belong to are in the list as written and are found first ("weiße Schokolade", "brown rice").
_PLAIN = frozenset(
    """
    frisch bio klein gross mittelgross mittel reif rot gelb grün jung mehlig festkochend vorwiegend
    gehackt gerieben gemahlen fein grob ganz weich kalt warm lauwarm zimmerwarm flüssig geschmolzen
    tiefgekühlt tk gewürfelt geschält geschnitten ungesalzen gesalzen mild kräftig heiss kochend nativ
    weiss schwarz braun
    fresh organic small large medium ripe red yellow green chopped grated ground fine whole soft cold
    warm melted frozen diced peeled sliced unsalted salted extra virgin hot boiling lukewarm white
    black brown
    """.split()
)
_ADJECTIVE_ENDINGS = ("e", "er", "es", "en", "em")


def _is_plain(word: str) -> bool:
    if word in _PLAIN:
        return True
    return any(word.endswith(ending) and word[: -len(ending)] in _PLAIN for ending in _ADJECTIVE_ENDINGS)


def _find(key: str) -> Known | None:
    exact, other = _names()
    if key in exact:
        return exact[key]
    if key in other:
        return other[key]
    # "Zwiebeln" is in neither when the list writes only "Zwiebel" and the rules for plurals
    # do not reach from there; asked the other way round they do
    for plural in word_forms.plural_keys(key):
        if plural in exact:
            return exact[plural]
    return None


@lru_cache(maxsize=8192)
def known(name: str) -> Known | None:
    """The entry of the list a product of this name is; None when the name is not a sure one."""
    key = name_key(name).removeprefix("bio-")
    if (entry := _find(key)) is not None:
        return entry
    words = key.split(" ")
    while len(words) > 1 and _is_plain(words[0]):
        words = words[1:]
        if (entry := _find(" ".join(words))) is not None:
            return entry
    return None


def density(code: str) -> float | None:
    """Grams per millilitre of a food, when the list gives one for any of its names."""
    return _densities().get(code)


@lru_cache
def _densities() -> dict[str, float]:
    found: dict[str, float] = {}
    for _, _, entry in read_names():
        if entry.density is not None:
            found.setdefault(entry.code, entry.density)
    return found


_PLURAL_ENDINGS = ("en", "er", "es", "n", "e", "s")


def _stems(word: str) -> list[str]:
    """The word and what it could be without a plural ending: a product is "Champignons", the food "Champignon"."""
    found = [word]
    for ending in _PLURAL_ENDINGS:
        if word.endswith(ending) and len(word) - len(ending) >= 4:
            found.append(word[: -len(ending)])
    return found


def search(query: str, language: str, limit: int = 20) -> list[Food]:
    """Foods whose name holds every word of the query; plain foods before dishes, raw before cooked."""
    words = [word for word in name_key(query).split(" ") if word]
    if not words:
        return []
    stems = [_stems(word) for word in words]
    # What the kitchen means by the word comes first: "Zwiebel" is the onion, not the onion tart
    named = known(query)
    hits = []
    for item in foods().values():
        name = name_key(item.name(language))
        is_named = named is not None and item.code == named.code
        if not is_named and not all(any(stem in name for stem in forms) for forms in stems):
            continue
        parts = set(_WORD.findall(name))
        rank = (
            not is_named,
            item.code[0] in _DISHES,
            -sum(any(stem in parts for stem in forms) for forms in stems),
            not (name.endswith(" roh") or name.endswith(" raw") or " " not in name),
            not name.startswith(words[0]),
            len(name),
            name,
        )
        hits.append((rank, item))
    hits.sort(key=lambda hit: hit[0])
    return [item for _, item in hits[:limit]]
