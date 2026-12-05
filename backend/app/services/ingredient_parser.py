"""Read a line of a recipe or of the shopping list: "200 g Mehl", "1 1/2 cups flour, sifted".

Only what the line says for sure is taken apart: an amount at its start, a unit the household
or the catalogue knows, the name, and what follows a comma or stands in brackets as a note.
Everything else stays in the name, so nothing is guessed away.
"""

import re
import unicodedata
from dataclasses import dataclass
from fractions import Fraction

from app.services.quantity import parse_amount

NAME_LENGTH = 120
NOTE_LENGTH = 200

_VULGAR = {
    "½": "1/2",
    "⅓": "1/3",
    "⅔": "2/3",
    "¼": "1/4",
    "¾": "3/4",
    "⅕": "1/5",
    "⅛": "1/8",
    "⅜": "3/8",
    "⅝": "5/8",
    "⅞": "7/8",
}
_VULGAR_PATTERN = re.compile(f"(\\d)?\\s*([{''.join(_VULGAR)}])")
_BULLET = re.compile(r"^\s*(?:[-–—•*·▢□☐]\s+|\d{1,2}[.)]\s+(?=\D))")
_ABOUT = re.compile(r"^(?:ca\.?|circa|etwa|ungefähr|about|approx\.?|approximately|around)\s+", re.IGNORECASE)
_NUMBER = r"\d+\s+\d+\s*/\s*\d+|\d+\s*/\s*\d+|\d+(?:[.,]\d+)?"
# An amount, optionally a range ("1-2", "2 bis 3", "2 to 3"): the lower end counts
_AMOUNT = re.compile(rf"^({_NUMBER})(?:\s*(?:-|–|bis|to)\s*(?:{_NUMBER}))?(?![\d/])")
_WORD_AMOUNTS = {
    "ein": 1, "eine": 1, "einen": 1, "einem": 1, "einer": 1, "a": 1, "an": 1, "one": 1,
    "halbe": Fraction(1, 2), "halber": Fraction(1, 2), "halbes": Fraction(1, 2), "half": Fraction(1, 2),
    "zwei": 2, "two": 2, "drei": 3, "three": 3,
}  # fmt: skip
_WORD = re.compile(r"^([^\W\d_]+)\b\s*", re.UNICODE)
# A unit: letters with an optional dot ("EL", "Msp.", "fl oz" is handled as two words)
_UNIT = re.compile(r"^([^\W\d_]+\.?)(?=\s|$|\()", re.UNICODE)
_BRACKETS = re.compile(r"\s*[(\[]([^()\[\]]*)[)\]]")
_OF = re.compile(r"^(?:of|von)\s+", re.IGNORECASE)
# What a line is for, at its end: a note, so "Öl zum Braten" is the product "Öl"
_PURPOSE = re.compile(
    r"\s+((?:zum|zur)\s+\S.*"
    r"|(?:for|to)\s+(?:serv(?:e|ing)|garnish(?:ing)?|(?:deep[- ])?frying|greasing|dusting|sprinkling|brushing"
    r"|drizzling|taste|decorat(?:e|ing)))$",
    re.IGNORECASE,
)
# Something else to take instead, with an amount of its own ("150 g Sojagranulat oder 500 g veganes
# Hack"): a note, or the product would be named after both. "Butter oder Margarine" stays one name.
_ALTERNATIVE = re.compile(r"\s+((?:oder|or|bzw\.?)\s+(?:ca\.?\s+|etwa\s+|about\s+)?\d.*)$", re.IGNORECASE)
# How recipe sites write "one or more": "Zwiebel(n)", "Zehe/n", "Zweig(e)", "clove(s)"
_OPTIONAL_PLURAL = re.compile(r"(?<=[^\W\d_])(?:\((?:n|en|e|s|er|nen|es)\)|/(?:n|en|e|s)(?![^\W\d_]))", re.IGNORECASE)
# "a few sprigs", "etwas Öl": no amount to count with; the word goes to the note
_VAGUE = re.compile(r"^(a few|a couple of|some|ein paar|einige|etwas|ein wenig|ein bisschen)\s+(?=\S)", re.IGNORECASE)


@dataclass(frozen=True)
class ParsedLine:
    amount: Fraction | None
    # The unit as written, lower case and without a dot; None if the line has none
    unit: str | None
    name: str
    note: str | None


def unit_key(text: str) -> str:
    return clean(text).casefold().rstrip(".")


_JOINERS = "\u200c\u200d"  # part of some scripts and of emoji


def _clean_char(char: str) -> str:
    category = unicodedata.category(char)
    if category == "Cf":
        # Invisible marks (soft hyphen, zero-width space, direction marks) are dropped
        return char if char in _JOINERS else ""
    return " " if category[0] in "CZ" else char


def clean(text: str) -> str:
    """One line, single spaces, no control characters."""
    text = unicodedata.normalize("NFC", text)
    return " ".join("".join(_clean_char(char) for char in text).split())


def name_key(text: str) -> str:
    """How names are compared: lower case, single spaces."""
    return clean(text).casefold()


def _join_notes(parts: list[str]) -> str | None:
    note = ", ".join(part for part in (part.strip(" ,;") for part in parts) if part)
    return note[:NOTE_LENGTH] or None


def parse_line(text: str, is_unit=lambda key: False) -> ParsedLine:
    """``is_unit(key)`` tells whether the household or the catalogue knows a unit of that name."""
    original = clean(text)
    line = _BULLET.sub("", original)
    line = _VULGAR_PATTERN.sub(lambda m: f"{m.group(1) + ' ' if m.group(1) else ''}{_VULGAR[m.group(2)]} ", line)
    line = _OPTIONAL_PLURAL.sub("", line)
    line = " ".join(line.split())
    line = _ABOUT.sub("", line)

    vague: str | None = None
    if match := _VAGUE.match(line):
        vague, line = match.group(1), line[match.end() :]

    amount: Fraction | None = None
    if vague:
        pass
    elif match := _AMOUNT.match(line):
        amount = parse_amount(" ".join(match.group(1).split()))
        if amount is not None:
            line = line[match.end() :].lstrip()
    elif (match := _WORD.match(line)) and match.group(1).casefold() in _WORD_AMOUNTS and match.end() < len(line):
        amount = Fraction(_WORD_AMOUNTS[match.group(1).casefold()])
        line = line[match.end() :]
        if line.casefold().startswith(("a ", "an ")) and amount == Fraction(1, 2):  # "half a lemon"
            line = line.split(" ", 1)[1]

    unit: str | None = None
    if amount is not None and (match := _UNIT.match(line)):
        key = unit_key(match.group(1))
        rest = line[match.end() :].lstrip()
        # "fl oz": two words that are one unit
        if (second := _UNIT.match(rest)) and is_unit(joined := f"{key}{unit_key(second.group(1))}"):
            unit, line = joined, rest[second.end() :].lstrip()
        elif is_unit(key):
            unit, line = key, rest
        line = _OF.sub("", line) if unit else line

    notes = [part for part in _BRACKETS.findall(line)]
    line = _BRACKETS.sub("", line)
    name, _, after_comma = line.partition(",")
    name = name.strip(" .;:-–")
    alternative = ""
    if match := _ALTERNATIVE.search(name):
        name, alternative = name[: match.start()].strip(" .;:-–"), match.group(1)
    purpose = ""
    if match := _PURPOSE.search(name):
        name, purpose = name[: match.start()].strip(" .;:-–"), match.group(1)
    if not name:
        # Nothing but an amount, or only a note: the line as it was written is the name
        return ParsedLine(None, None, original[:NAME_LENGTH], None)
    note = _join_notes([vague or "", purpose, alternative, after_comma, *notes])
    return ParsedLine(amount, unit, name[:NAME_LENGTH], note)
