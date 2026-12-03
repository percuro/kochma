"""Read a Wikibooks recipe page (wikitext) into a catalogue recipe.

Wikibooks recipes are written by many hands: the facts are in a template (German
``Kochbuch/ Vorlage/ RezeptBox``, English ``Recipe summary``) or an old table, and the body is
headings with lists under them whose names vary ("Zutaten für den Teig", "Procedure",
"Directions"). The reader sorts headings into ingredients, steps, notes and what is left out,
and refuses a page it cannot make a recipe of (``Skip``) rather than guessing.
"""

import html
import re
from urllib.parse import quote

LICENSE = "CC BY-SA 4.0"
LICENSE_URL = "https://creativecommons.org/licenses/by-sa/4.0/"
WIKIS = {"de": "https://de.wikibooks.org", "en": "https://en.wikibooks.org"}
CREDIT = {"de": "Wikibooks-Autorinnen und -Autoren", "en": "Wikibooks contributors"}

MAX_LINE = 300
MAX_STEP = 5000
MAX_NOTES = 10_000
MAX_DESCRIPTION = 2000


class Skip(Exception):  # noqa: N818 - a reason, not an error
    """The page is no recipe the catalogue can show; the message says why (for the statistics)."""


# ---------- Templates ----------

_BOX = {
    "de": re.compile(r"\{\{\s*:?\s*Kochbuch/[ _]?Vorlage/[ _]?RezeptBox", re.IGNORECASE),
    "en": re.compile(r"\{\{\s*(?:Template:)?\s*recipe[ _]?summary", re.IGNORECASE),
}
_IMAGE_KEYS = ("bild", "image")
_FILE_LINK = re.compile(r"\[\[\s*(?:Datei|Bild|File|Image)\s*:\s*([^|\]]+)", re.IGNORECASE)


def template_at(text: str, start: int) -> tuple[str, int]:
    """The template beginning at ``start`` ("{{"), with nested templates and links, and where it ends."""
    depth = 0
    index = start
    while index < len(text) - 1:
        pair = text[index : index + 2]
        if pair in ("{{", "[["):
            depth += 1
            index += 2
            continue
        if pair in ("}}", "]]"):
            depth -= 1
            index += 2
            if depth == 0:
                return text[start:index], index
            continue
        index += 1
    return text[start:], len(text)


def split_params(template: str) -> dict[str, str]:
    """Named parameters of a template, keys lower case; nested templates and links stay whole."""
    body = template[2:-2]
    parts: list[str] = []
    depth = 0
    current: list[str] = []
    index = 0
    while index < len(body):
        pair = body[index : index + 2]
        if pair in ("{{", "[["):
            depth += 1
            current.append(pair)
            index += 2
            continue
        if pair in ("}}", "]]"):
            depth -= 1
            current.append(pair)
            index += 2
            continue
        if body[index] == "|" and depth == 0:
            parts.append("".join(current))
            current = []
        else:
            current.append(body[index])
        index += 1
    parts.append("".join(current))
    params: dict[str, str] = {}
    for part in parts[1:]:
        if "=" in part:
            key, value = part.split("=", 1)
            value = _COMMENT.sub("", value).strip()
            if value:
                params[" ".join(key.split()).casefold()] = value
    return params


def box(text: str, lang: str) -> dict[str, str]:
    match = _BOX[lang].search(text)
    if not match:
        return {}
    template, _ = template_at(text, match.start())
    return split_params(template)


def _file_name(value: str) -> str | None:
    value = value.strip()
    if match := _FILE_LINK.search(value):
        value = match.group(1)
    value = value.split("|", 1)[0].strip()
    value = re.sub(r"^(?:Datei|Bild|File|Image)\s*:\s*", "", value, flags=re.IGNORECASE)
    if not value or not re.search(r"\.(?:jpe?g|png|webp|tiff?)$", value, re.IGNORECASE):
        return None
    name = " ".join(value.replace("_", " ").split())
    return name[0].upper() + name[1:]


def image_name(text: str, lang: str) -> str | None:
    """The page's picture: the one in the recipe box, else the first photo linked in the text."""
    params = box(text, lang)
    for key in _IMAGE_KEYS:
        if params.get(key) and (name := _file_name(params[key])):
            return name
    for match in _FILE_LINK.finditer(text):
        if name := _file_name(match.group(1)):
            return name
    return None


# ---------- Inline markup ----------

_COMMENT = re.compile(r"<!--.*?(?:-->|$)", re.DOTALL)
_REF = re.compile(r"<ref[^>/]*/>|<ref[^>]*>.*?</ref>", re.DOTALL | re.IGNORECASE)
_TAG = re.compile(r"</?[a-zA-Z][^>]*>")
_EXTERNAL = re.compile(r"\[(?:https?:)?//[^\s\]]+(?:\s+([^\]]*))?\]")
_LINK = re.compile(r"\[\[([^\[\]|]*)(?:\|([^\[\]]*))?\]\]")
_FILE_ANY = re.compile(r"\[\[\s*(?:Datei|Bild|File|Image|Kategorie|Category|Media)\s*:", re.IGNORECASE)
_INTERWIKI = re.compile(r"^\s*(?:w|wikipedia|wikt|commons|de|en)\s*:", re.IGNORECASE)


def _remove_links_to_files(text: str) -> str:
    """[[File:…]] and [[Kategorie:…]] go away whole, with links nested in their captions."""
    while match := _FILE_ANY.search(text):
        _, end = template_at(text, match.start())
        text = text[: match.start()] + text[end:]
    return text


def _link_text(match: re.Match) -> str:
    target, label = match.group(1), match.group(2)
    if label is not None:
        return label
    target = _INTERWIKI.sub("", target)
    target = re.sub(r"^(?:Kochbuch/\s*|Cookbook\s*:\s*)", "", target.strip(), flags=re.IGNORECASE)
    return target.split("#", 1)[0]


def _drop_templates(text: str) -> str:
    out = []
    index = 0
    while (start := text.find("{{", index)) != -1:
        out.append(text[index:start])
        template, end = template_at(text, start)
        out.append(_template_text(template))
        index = end
    out.append(text[index:])
    return "".join(out)


def _template_text(template: str) -> str:
    """A few inline templates say something worth keeping ({{convert|200|g}}, {{frac|1|2}})."""
    inner = template[2:-2]
    parts = [part.strip() for part in inner.split("|")]
    name = parts[0].casefold() if parts else ""
    if name in ("convert", "cvt") and len(parts) >= 3:
        return f"{parts[1]} {parts[2]}"
    if name in ("frac", "fraction") and len(parts) >= 3:
        whole = f"{parts[1]} " if len(parts) >= 4 else ""
        numerator, denominator = (parts[2], parts[3]) if len(parts) >= 4 else (parts[1], parts[2])
        return f"{whole}{numerator}/{denominator}"
    return ""


def inline(text: str) -> str:
    """One line of wikitext as plain text."""
    text = _COMMENT.sub("", text)
    text = _REF.sub("", text)
    text = _remove_links_to_files(text)
    text = _drop_templates(text)
    for _ in range(3):  # links inside link labels
        text = _LINK.sub(_link_text, text)
    text = _EXTERNAL.sub(lambda m: m.group(1) or "", text)
    text = re.sub(r"<br\s*/?>", " ", text, flags=re.IGNORECASE)
    text = _TAG.sub("", text)
    text = text.replace("'''", "").replace("''", "")
    text = html.unescape(text)
    return " ".join(text.split())


# ---------- Page structure ----------

_HEADING = re.compile(r"^(={2,6})\s*(.*?)\s*\1\s*$", re.MULTILINE)
_TABLE = re.compile(r"^\{\|.*?^\|\}", re.DOTALL | re.MULTILINE)
_GALLERY = re.compile(r"<gallery[^>]*>.*?</gallery>", re.DOTALL | re.IGNORECASE)

_IGNORED = re.compile(
    r"weblink|siehe auch|see also|quelle|source|referenc|fußnote|footnote|einzelnachweis|bilder|gallery|galerie"
    r"|foto|photo|abkürzung|kochgeschirr|utensil|werkzeug|equipment|tools|benötigt|navigation|external link"
    r"|video|nährwert|nutrition|literatur|links?$|zubereitungszeit",
    re.IGNORECASE,
)
_INGREDIENTS = re.compile(r"zutat|ingredient|einkaufsliste", re.IGNORECASE)
_STEPS = re.compile(
    r"zubereitung|vorbereitung|^rezept$|^anleitung|herstellung|procedure|direction|method|instruction|preparation"
    r"|^steps?$|^make|^cooking|^assembly|kochen$|backen$",
    re.IGNORECASE,
)
_NOTES = re.compile(
    r"tipp|anmerkung|hinweis|variant|variation|servier|serving|beilage|warnung|warning|note|tip|suggest|vorbemerkung"
    r"|verwendung|aufbewahr|storage|lager|haltbar|history|geschichte|herkunft|about",
    re.IGNORECASE,
)


def _sections(body: str) -> list[tuple[int, str, str]]:
    """(level, heading, text) in page order; the text before the first heading has level 0."""
    sections = []
    last, level, heading = 0, 0, ""
    for match in _HEADING.finditer(body):
        sections.append((level, heading, body[last : match.start()]))
        level, heading, last = len(match.group(1)), inline(match.group(2)), match.end()
    sections.append((level, heading, body[last:]))
    return sections


def _items(text: str) -> tuple[list[str], list[str]]:
    """List items and paragraphs of a section, as plain text."""
    items: list[str] = []
    paragraphs: list[str] = []
    paragraph: list[str] = []

    def end_paragraph():
        if paragraph:
            if joined := inline(" ".join(paragraph)):
                paragraphs.append(joined)
            paragraph.clear()

    for raw in text.splitlines():
        line = raw.strip()
        if not line or line.startswith(("----", "__")):
            end_paragraph()
            continue
        if line[0] in "*#":
            end_paragraph()
            content = line.lstrip("*#:; ").strip()
            if content and (plain := inline(content)):
                items.append(plain)
            continue
        if line[0] in ":;" and items:
            if plain := inline(line.lstrip(":; ")):
                items[-1] = f"{items[-1]} {plain}"
            continue
        paragraph.append(line)
    end_paragraph()
    return items, paragraphs


_SIGNATURE = re.compile(
    r"^(?:von|erfasst von|eingestellt von|autor|by|submitted by|contributed by)\b.{0,80}$"
    r"|^\(?\d{1,2}\.\d{1,2}\.\d{2,4}\)?$",
    re.IGNORECASE,
)


def _useful(paragraphs: list[str]) -> list[str]:
    return [p for p in paragraphs if not _SIGNATURE.match(p) and not p.endswith(":") and len(p) > 2]


# ---------- Facts ----------

_WORD_NUMBERS = {
    "eine": 1, "einen": 1, "ein": 1, "zwei": 2, "drei": 3, "vier": 4, "fünf": 5, "sechs": 6, "acht": 8, "zehn": 10,
    "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "eight": 8, "ten": 10, "a dozen": 12,
}  # fmt: skip
_SERVINGS = re.compile(
    r"(\d+|" + "|".join(_WORD_NUMBERS) + r")\s*(?:[-–]\s*\d+\s*)?"
    r"(?:personen|person|portionen|portion|servings?|people|persons|stück|stk|pieces|serves)?",
    re.IGNORECASE,
)


def servings(text: str | None) -> int | None:
    if not text:
        return None
    text = inline(text)
    match = re.search(r"\d+", text) or re.search(r"\b(" + "|".join(_WORD_NUMBERS) + r")\b", text, re.IGNORECASE)
    if not match:
        return None
    value = match.group(0)
    number = int(value) if value.isdigit() else _WORD_NUMBERS[value.casefold()]
    return number if 0 < number <= 100 else None


_DURATION = re.compile(
    r"(\d+(?:[.,]\d+)?)(?:\s*[-–]\s*\d+(?:[.,]\d+)?)?\s*"
    r"(h\b|std|stunde|hour|hr|min|minute|tag|day|nacht|night)",
    re.IGNORECASE,
)


def minutes(text: str | None) -> int | None:
    """ "ca. 1,5 - 2 h" -> 90, "45 min" -> 45, "1 hour 20 minutes" -> 80; the lower end of a range."""
    if not text:
        return None
    total = 0.0
    for number, unit in _DURATION.findall(inline(text)):
        value = float(number.replace(",", "."))
        unit = unit.casefold()
        if unit.startswith(("tag", "day", "nacht", "night")):
            value *= 24 * 60
        elif unit.startswith(("h", "std", "stunde")):
            value *= 60
        total += value
    result = round(total)
    return result if 0 < result <= 10_000 else None


def _old_table(text: str, label: str) -> str | None:
    """A value of the old German overview table: "||Rezeptmenge für:\n||6 Personen"."""
    match = re.search(rf"\|\|\s*{label}[^\n]*\n\s*\|\|\s*([^\n]+)", text, re.IGNORECASE)
    return match.group(1).strip() if match else None


_SECTION_NAME = re.compile(
    r"^(?:zutaten|ingredients?)\s*(?:für|for)?\s*(?:den|die|das|the)?\s*[:\-–]?\s*", re.IGNORECASE
)
_FOR_PEOPLE = re.compile(r"(?:für|for)\s+(\S+)\s+(?:personen|person|portionen|people|servings)", re.IGNORECASE)


def _ingredient_section(heading: str) -> tuple[str | None, int | None]:
    """ "Zutaten für den Teig" -> ("Teig", None), "Zutaten für 4 Personen" -> (None, 4)."""
    if match := _FOR_PEOPLE.search(heading):
        return None, servings(match.group(1))
    name = _SECTION_NAME.sub("", heading).strip(" ():")
    if re.match(r"^\(?\d", name):
        return None, servings(name)
    return (name[:80] or None), None


def _looks_like_ingredients(items: list[str]) -> bool:
    """Short lines, most starting with an amount: a list of ingredients under an unusual heading."""
    if not items:
        return False
    short = sum(1 for item in items if len(item) <= 80)
    counted = sum(1 for item in items if re.match(r"^(?:ca\.\s*)?[\d½¼¾⅓⅔]", item))
    return short == len(items) and counted * 2 >= len(items)


# ---------- The page ----------


def page_url(title: str, lang: str) -> str:
    return f"{WIKIS[lang]}/wiki/{quote(title.replace(' ', '_'), safe='/:(),')}"


def history_url(title: str, lang: str) -> str:
    return f"{WIKIS[lang]}/w/index.php?title={quote(title.replace(' ', '_'), safe='/:(),')}&action=history"


def _title(title: str, lang: str) -> str:
    title = re.sub(r"^(?:Kochbuch/\s*|Cookbook\s*:\s*)", "", title)
    return title.strip()[:160]


# Categories that are no use as a tag
_NOT_TAGS = frozenset(
    (
        "easy|medium difficulty|difficult|very difficult|very easy|halal|kosher|recipes|cookbook|featured recipes"
        "|incomplete|public domain|stub|recipes with metric units|recipes with us customary units"
        "|recipes needing images|recipes with images"
    ).split("|")
)


def _tags(categories: list[str], lang: str, facts: dict[str, str]) -> list[str]:
    tags: list[str] = []
    veg = (facts.get("vegetarisch") or "").casefold()
    lowered_categories = " ".join(categories).casefold()
    if veg.startswith("vegan") or "vegane rezepte" in lowered_categories or "vegan recipes" in lowered_categories:
        tags.append("vegan")
    elif veg.startswith("ja") or "vegetarische rezepte" in lowered_categories:
        tags.append("vegetarisch")
    elif "vegetarian recipes" in lowered_categories:
        tags.append("vegetarian")
    for category in categories:
        name = re.sub(r"^(?:Kategorie|Category)\s*:\s*", "", category)
        name = re.sub(r"^Kochbuch/\s*", "", name)
        lowered = name.casefold()
        if lowered in ("alle rezepte", "recipes", "recipes with images") or "stub" in lowered or "veg" in lowered:
            continue
        if lowered.startswith(("recipes for ", "recipes using ", "recipes with ")) or lowered in _NOT_TAGS:
            continue
        if lowered.endswith(" recipes"):
            name = name[: -len(" recipes")]
        name = re.sub(r"[- ]?rezepte$", "", name, flags=re.IGNORECASE).strip()
        if name.casefold() in _NOT_TAGS:
            continue
        if 1 < len(name) <= 40 and name.casefold() not in (t.casefold() for t in tags):
            tags.append(name)
    return tags[:6]


# What meal a recipe suits, by its categories (without "Kategorie:Kochbuch/ " or "Category:")
_MEAL_CATEGORIES = {
    "breakfast": {"breakfast recipes", "brot und brötchen", "frühstück"},
    "snack": {
        "snack recipes",
        "snacks",
        "gebäck und kuchen",
        "gebäck",
        "kuchen",
        "torten",
        "weihnachtsgebäck",
    },
    "main": {
        "main course recipes",
        "recipes for soup",
        "recipes for stew",
        "fleischgerichte",
        "fischgerichte",
        "nudelgerichte",
        "gemüsegerichte",
        "suppen und eintöpfe",
        "geflügelrezepte",
        "aufläufe",
        "kartoffelgerichte",
        "reisgerichte",
        "eier- und mehlspeisen",
        "risotto",
    },
}
# German Wikibooks has no category for breakfast: told by the title
_BREAKFAST_TITLE = re.compile(
    r"müsli|porridge|haferbrei|rührei|eierspeis|omelet|marmelade|konfitüre|aufstrich|french toast|granola",
    re.IGNORECASE,
)


def meals(categories: list[str], title: str) -> list[str]:
    """The meals a recipe suits (breakfast, main, snack), from its categories and title; may be none."""
    names = {
        re.sub(r"^(?:(?:Kategorie|Category)\s*:\s*)?(?:Kochbuch/\s*)?", "", category).strip().casefold()
        for category in categories
    }
    found = [kind for kind, known in _MEAL_CATEGORIES.items() if names & known]
    if "breakfast" not in found and _BREAKFAST_TITLE.search(title):
        found.insert(0, "breakfast")
    return found


def parse(page: dict, lang: str) -> dict:
    """A catalogue recipe from a fetched page (title, content, categories, pageid, revid)."""
    content = page.get("content") or ""
    if not content.strip():
        raise Skip("empty")
    if re.match(r"^\s*#(?:redirect|weiterleitung)", content, re.IGNORECASE):
        raise Skip("redirect")
    facts = box(content, lang)
    # Facts of the old German table where there is no template
    if lang == "de" and not facts:
        facts = {
            key: value
            for key, value in (
                ("portionen", _old_table(content, "Rezeptmenge für")),
                ("zubereitungszeit", _old_table(content, "Zeitbedarf")),
            )
            if value
        }
    body = _GALLERY.sub("", _TABLE.sub("", _COMMENT.sub("", content)))

    description_parts: list[str] = []
    ingredients: list[dict] = []
    steps: list[str] = []
    notes: list[str] = []
    servings_found: int | None = None
    # What the headings so far were: "ingredients", "steps", "notes", "ignored"
    mode: str | None = None
    mode_level = 0
    for level, heading, text in _sections(body):
        items, paragraphs = _items(text)
        paragraphs = _useful(paragraphs)
        if level == 0:
            description_parts += paragraphs
            continue
        # A sub-heading inherits its parent's kind unless it names its own
        if _INGREDIENTS.search(heading):
            kind = "ingredients"
        elif _STEPS.search(heading):
            kind = "steps"
        elif _IGNORED.search(heading):
            kind = "ignored"
        elif _NOTES.search(heading):
            kind = "notes"
        elif mode in ("ingredients", "steps", "notes", "ignored") and level > mode_level:
            kind = mode
        elif mode == "ingredients" and _looks_like_ingredients(items):
            kind = "ingredients"
        elif not ingredients and _looks_like_ingredients(items):
            kind = "ingredients"
        elif ingredients and not steps:
            kind = "steps"
        else:
            kind = "notes"
        if kind != mode or level <= mode_level:
            mode, mode_level = kind, level

        if kind == "ingredients":
            section, people = _ingredient_section(heading) if _INGREDIENTS.search(heading) else (heading[:80], None)
            servings_found = servings_found or people
            if not items and paragraphs and len(paragraphs) <= 3:
                # "Zutaten: 200 g Mehl, 2 Eier, …" written as a sentence: not readable as lines
                notes.append(f"{heading}: " + " ".join(paragraphs))
                continue
            for item in items:
                if len(item) <= MAX_LINE:
                    ingredients.append({"text": item, "section": section})
            # Paragraphs among ingredients are hints ("Für eine Springform"), kept as notes
            notes += paragraphs
        elif kind == "steps":
            label = "" if _STEPS.search(heading) else f"{heading}: "
            for index, part in enumerate(items + paragraphs if items else paragraphs):
                steps.append((label if index == 0 else "") + part)
        elif kind == "notes":
            content_lines = [f"• {item}" for item in items] + paragraphs
            if content_lines:
                notes.append(f"{heading}\n" + "\n".join(content_lines))

    if len(ingredients) < 2:
        raise Skip("no ingredients")
    if not steps or sum(len(step) for step in steps) < 40:
        raise Skip("no steps")

    title = _title(page["title"], lang)
    description = " ".join(description_parts).strip()
    # The title repeated in bold at the start is no description
    rest = description[len(title) :].strip(" .:-–")
    if description.casefold().startswith(title.casefold()) and (not rest or rest[0].isupper()):
        description = rest
    prep = minutes(facts.get("zubereitungszeit") or facts.get("time") or facts.get("prep time"))
    total = minutes(facts.get("zeit bis servierung") or facts.get("total time"))
    cook = minutes(facts.get("cook time"))
    if cook is None and total and prep and total > prep:
        cook = total - prep
    count = (
        servings(facts.get("portionen") or facts.get("servings") or facts.get("yield") or facts.get("serves"))
        or servings_found
    )
    return {
        "id": f"wb-{lang}-{page['pageid']}",
        "lang": lang,
        "source": "wikibooks",
        "title": title,
        "description": description[:MAX_DESCRIPTION] or None,
        "servings": count,
        "prep_minutes": prep,
        "cook_minutes": cook,
        "tags": _tags(page.get("categories", []), lang, facts),
        "meals": meals(page.get("categories", []), title),
        "ingredients": ingredients[:200],
        "steps": [step[:MAX_STEP] for step in steps[:100]],
        "notes": "\n\n".join(notes)[:MAX_NOTES] or None,
        "url": page_url(page["title"], lang),
        "revision": page.get("revid"),
        "license": LICENSE,
        "license_url": LICENSE_URL,
        "credit": CREDIT[lang],
        "credit_url": history_url(page["title"], lang),
        "image_name": image_name(content, lang),
    }
