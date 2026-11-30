"""Helpers for the tests of recipes, the shopping list and photos."""

import io

from PIL import Image

SHAKSHUKA = {
    "title": "Shakshuka",
    "description": "Eggs poached in a spiced tomato sauce.",
    "servings": 4,
    "prep_minutes": 10,
    "cook_minutes": 25,
    "tags": ["Vegetarian", "quick"],
    "ingredients": [
        {"text": "2 EL Olivenöl"},
        {"text": "1 Zwiebel, gewürfelt"},
        {"text": "800 g Tomaten (aus der Dose)"},
        {"text": "1/2 TL Kreuzkümmel"},
        {"text": "4 Eier", "section": "Zum Schluss"},
        {"text": "Salz"},
    ],
    "steps": [
        "Zwiebel in Öl anschwitzen.",
        "Tomaten 15 Minuten köcheln.",
        "Eier hineinschlagen, 8 Minuten stocken lassen.",
    ],
}


def photo(width: int = 800, height: int = 600, kind: str = "JPEG", exif_orientation: int | None = None) -> bytes:
    """An image file of that size."""
    image = Image.new("RGB", (width, height), (120, 40, 90))
    out = io.BytesIO()
    options = {}
    if exif_orientation is not None:
        exif = Image.Exif()
        exif[0x0112] = exif_orientation
        exif[0x8825] = {1: "N", 2: (48.0, 12.0, 0.0)}  # a position, which must not be kept
        options["exif"] = exif
    image.save(out, kind, **options)
    return out.getvalue()


def lines(recipe: dict) -> list[tuple]:
    """(amount, unit name, product name, note, section) of each ingredient."""
    return [
        (i["amount"], i["unit"]["name"] if i["unit"] else None, i["product"]["name"], i["note"], i["section"])
        for i in recipe["ingredients"]
    ]
