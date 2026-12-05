"""One apple, three apples: whether two product names are the singular and the plural of one thing.

A household that buys "Äpfel" and cooks with "1 Apfel" means one product. Names are compared as
``name_key`` writes them (lower case; "ß" is "ss"). Only the last word changes ("rote Zwiebel",
"rote Zwiebeln"), by the endings German and English plurals take, in German with or without an
umlaut in the stem ("Apfel"/"Äpfel", "Nuss"/"Nüsse", "Blatt"/"Blätter").

The rules are loose on purpose, because they are never used to make up a word: they only ask
whether a name is a form of a product the household already has. Pairs that fit the endings and
are two things all the same ("Kohl" and "Kohle") are listed in ``_TWO_THINGS``; every pair found
so is a line of tests/data/word_forms.tsv.
"""

# Shorter stems take no ending: "Ei" is not "Eis", "Öl" not "Öle"
MIN_STEM = 3
_ENDINGS = ("e", "er", "n", "en", "s", "se", "es")
_UMLAUT = {"a": "ä", "o": "ö", "u": "ü"}
# Plurals the endings do not reach
_IRREGULAR = {"ei": "eier"}
# Fit the endings, but are two things
_TWO_THINGS = frozenset(
    {
        ("kohl", "kohle"),
        ("topf", "topfen"),
        ("kraut", "kräuter"),
        ("butt", "butter"),
        ("kirsch", "kirsche"),
        ("korn", "körner"),
        ("mint", "mints"),
        ("pepper", "peppers"),
        ("clove", "cloves"),
    }
)


def _umlauted(word: str) -> str | None:
    """The word with its last a, o or u as an umlaut ("au" becomes "äu"); None without one."""
    for index in range(len(word) - 1, -1, -1):
        char = word[index]
        if char in _UMLAUT:
            if char == "u" and index > 0 and word[index - 1] == "a":
                index -= 1
            return word[:index] + _UMLAUT[word[index]] + word[index + 1 :]
    return None


def plurals(word: str) -> set[str]:
    """What the plural of a word could be."""
    if word in _IRREGULAR:
        return {_IRREGULAR[word]}
    if len(word) < MIN_STEM:
        return set()
    found = {word + ending for ending in _ENDINGS}
    if (other := _umlauted(word)) is not None:
        found.add(other)
        found.update(other + ending for ending in _ENDINGS)
    # English: berry, berries; leaf, leaves; knife, knives
    if word.endswith("y"):
        found.add(word[:-1] + "ies")
    if word.endswith("f"):
        found.add(word[:-1] + "ves")
    if word.endswith("fe"):
        found.add(word[:-2] + "ves")
    return found


def _split(key: str) -> tuple[str, str]:
    head, _, last = key.rpartition(" ")
    return head, last


def plural_keys(key: str) -> set[str]:
    """The names that could be the plural of the name ``key``."""
    head, last = _split(key)
    prefix = f"{head} " if head else ""
    return {prefix + plural for plural in plurals(last) if tuple(sorted((key, prefix + plural))) not in _TWO_THINGS}


def is_plural_of(plural: str, singular: str) -> bool:
    return plural in plural_keys(singular)


def same(a: str, b: str) -> bool:
    """Whether the names ``a`` and ``b`` are one thing, in the singular and the plural."""
    return a != b and (is_plural_of(a, b) or is_plural_of(b, a))
