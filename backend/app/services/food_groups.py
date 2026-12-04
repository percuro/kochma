"""Food groups people avoid: the 14 allergens the EU requires to be declared, and what is often not liked.

A product belongs to the groups its name suggests until the household says otherwise
(Product.food_groups_set). The patterns err on the side of a group: a nut allergy is better
warned about once too often than once too rarely. ``meat`` covers its parts, so someone who eats
no meat does not need to name pork, beef and chicken one by one.
"""

import re
from dataclasses import dataclass
from functools import lru_cache

LANGUAGES = ("de", "en")


@dataclass(frozen=True)
class FoodGroup:
    key: str
    names: dict[str, str]
    # One of the 14 allergens of EU regulation 1169/2011 (Annex II)
    allergen: bool
    pattern: re.Pattern | None
    # What looks like the group but is not ("Muskatnuss" is no nut, "Kokosmilch" no milk)
    unless: re.Pattern | None = None

    def name(self, language: str) -> str:
        return self.names.get(language) or self.names["en"]


def _group(key: str, de: str, en: str, pattern: str | None, unless: str | None = None, allergen=False) -> FoodGroup:
    def compiled(text: str | None) -> re.Pattern | None:
        return None if text is None else re.compile(text, re.IGNORECASE)

    return FoodGroup(key, {"de": de, "en": en}, allergen, compiled(pattern), compiled(unless))


# A word on its own: "Ei", "Eier", "egg", but not "Reis" or "Weizen"
def _word(*words: str) -> str:
    return r"\b(?:" + "|".join(words) + r")\b"


CATALOG: tuple[FoodGroup, ...] = (
    # ----- Allergens (EU) -----
    _group(
        "gluten",
        "Gluten",
        "gluten",
        r"weizen|dinkel|roggen|gerste|hafer|emmer|einkorn|grünkern|kamut|mehl|grieß|griess|nudel|pasta|spaghetti"
        r"|penne|fusilli|farfalle|tagliatelle|lasagne|ravioli|tortellini|gnocchi|spätzle|brot|brötchen|semmel"
        r"|brösel|panko|couscous|bulgur|seitan|teig|zwieback|keks|kuchen|toast|baguette|croissant|knödel|malz"
        r"|wheat|spelt|\brye\b|barley|\boats?\b|oatmeal|flour|semolina|noodle|bread|\bbun|breadcrumb|cracker|biscuit",
        r"mandelmehl|kokosmehl|reismehl|maismehl|maisgrieß|buchweizen|kichererbsenmehl|kartoffelmehl|johannisbrot"
        r"|reisnudel|glasnudel|glutenfrei|almond flour|coconut flour|rice flour|corn ?flour|buckwheat|gluten.free"
        r"|rice noodle|schmalz",
        allergen=True,
    ),
    _group(
        "crustaceans",
        "Krebstiere",
        "crustaceans",
        r"garnele|shrimp|krabbe|hummer|languste|langustine|scampi|krebs|flusskrebs|gambas|prawn|lobster|crab"
        r"|crayfish|krill",
        allergen=True,
    ),
    _group(
        "eggs",
        "Eier",
        "eggs",
        _word("ei", "eier", "egg", "eggs")
        + r"|eier\b|hühnerei\b|wachtelei\b|eigelb|eiweiß|eiweiss|eiklar|eidotter|mayonnaise|mayo\b|eiernudel"
        r"|egg yolk|egg white|meringue|baiser",
        allergen=True,
    ),
    _group(
        "fish",
        "Fisch",
        "fish",
        r"fisch|lachs|thunfisch|forelle|kabeljau|dorsch|hering|matjes|sardine|sardelle|anchovi|makrele|zander"
        r"|seelachs|scholle|tilapia|pangasius|karpfen|saibling|heilbutt|rotbarsch|seehecht|seezunge|wolfsbarsch"
        r"|dorade|barsch|hecht|aal\b|stockfisch|bacalhau|kaviar|fish|salmon|tuna|trout|\bcod\b|herring|anchov"
        r"|mackerel|haddock|halibut|pollock|sea bass|sole\b|carp\b|caviar|worcester",
        r"fischstäbchen-?gewürz|tintenfisch",
        allergen=True,
    ),
    _group("peanuts", "Erdnüsse", "peanuts", r"erdnuss|erdnüss|peanut", allergen=True),
    _group(
        "soy",
        "Soja",
        "soy",
        r"soja|tofu|tempeh|edamame|miso|shoyu|tamari|\bsoy|soya",
        allergen=True,
    ),
    _group(
        "milk",
        "Milch",
        "milk",
        r"milch|butter|sahne|rahm|obers|joghurt|jogurt|quark|topfen|käse|kase\b|mozzarella|parmesan|parmigiano"
        r"|pecorino|grana|ricotta|mascarpone|feta|gouda|emmentaler|cheddar|camembert|brie\b|gorgonzola|halloumi"
        r"|burrata|crème fraîche|creme fraiche|schmand|kefir|molke|ghee|skyr|hüttenkäse|milk|cream|cheese|yogh?urt"
        r"|curd|whey|custard|pudding",
        r"kokosmilch|kokosnussmilch|hafermilch|mandelmilch|sojamilch|reismilch|haferdrink|erdnussbutter"
        r"|kakaobutter|mandelmus|cashewmus|coconut milk|coconut cream|oat milk|almond milk|soy milk|peanut butter"
        r"|cocoa butter|cream of tartar|vegan|pflanzlich|weinstein|leberkäs|butternut",
        allergen=True,
    ),
    _group(
        "nuts",
        "Schalenfrüchte (Nüsse)",
        "tree nuts",
        r"nuss|nüsse|mandel|haselnuss|walnuss|cashew|pistazie|pekan|paranuss|macadamia|marzipan|nougat|nutella"
        r"|krokant|almond|hazelnut|walnut|pistachio|pecan|brazil nut|praline|\bnuts?\b",
        r"muskatnuss|muskat|erdnuss|erdnüss|kokosnuss|kokos|peanut|nutmeg|coconut",
        allergen=True,
    ),
    _group("celery", "Sellerie", "celery", r"sellerie|celery|celeriac|selleriesalz", allergen=True),
    _group("mustard", "Senf", "mustard", r"senf|mustard|dijon", allergen=True),
    _group("sesame", "Sesam", "sesame", r"sesam|tahin|sesame|gomasio", allergen=True),
    _group(
        "sulphites",
        "Sulfite",
        "sulphites",
        r"wein\b|weißwein|rotwein|weisswein|roséwein|sekt|portwein|marsala|sherry|madeira|wine|sulfit|sulphit"
        r"|sulfite|sulphite|dörr|getrocknete aprikose|trockenobst|dried apricot",
        r"weintraube|weinbeere|weinstein|weinblatt|weinblätter|grape",
        allergen=True,
    ),
    _group("lupin", "Lupinen", "lupin", r"lupin", allergen=True),
    _group(
        "molluscs",
        "Weichtiere",
        "molluscs",
        r"muschel|auster|tintenfisch|kalmar|calamar|oktopus|octopus|krake|sepia|schnecke|escargot|mussel|clam"
        r"|oyster|squid|scallop|snail|cuttlefish|abalone",
        allergen=True,
    ),
    # ----- Often not liked, or not eaten -----
    _group(
        "meat",
        "Fleisch",
        "meat",
        r"fleisch|hack|faschiert|wurst|würst|würstchen|frankfurter|wiener|leberkäs|speck|steak|schnitzel|braten"
        r"|filet|gulasch|meat|mince|sausage|burger patt|patty",
        r"fruchtfleisch|kokosfleisch|seitan|tofu|vegan|vegetarisch|veggie|fischfilet|lachsfilet|forellenfilet|gehackt"
        r"|plant.based|zanderfilet|seelachsfilet|thunfischsteak|lachssteak|zum (?:an|aus|scharf )?braten",
    ),
    _group(
        "pork",
        "Schwein",
        "pork",
        r"schwein|speck|schinken|bacon|salami|chorizo|pancetta|guanciale|prosciutto|leberkäs|schmalz|kassler"
        r"|kasseler|mett\b|lardo|pork|\bham\b|lard\b|pepperoni|cabanossi|krakauer|bratwurst",
        r"putenschinken|putenspeck|geflügelschinken|truthahnschinken|rinderschinken|turkey ham|vegan"
        r"|butterschmalz|pflanzenschmalz|gänseschmalz|entenschmalz",
    ),
    _group(
        "beef",
        "Rind",
        "beef",
        r"rind|kalb|tafelspitz|roastbeef|bresaola|beef|veal|corned",
        r"rinde\b|käserinde|zitronenrinde|orangenrinde",
    ),
    _group("lamb", "Lamm", "lamb", r"lamm|schaf|lamb|mutton|hammel"),
    _group(
        "poultry",
        "Geflügel",
        "poultry",
        r"huhn|hühn|hähnchen|hendl|poulet|pute|truthahn|ente\b|entenbrust|entenkeule|entenschmalz|entenfett|gans"
        r"|gänse|geflügel|chicken|turkey|duck|goose|poultry|wachtel",
        r"hühnerei|wachtelei|gänseblümchen",
    ),
    _group(
        "offal",
        "Innereien",
        "offal",
        r"leber|niere|kutteln|beuschel|bries|kalbsherz|hühnerherz|zunge|blutwurst|liver|kidney|tripe|sweetbread"
        r"|giblets",
        r"leberkäs",
    ),
    _group(
        "mushrooms",
        "Pilze",
        "mushrooms",
        r"pilz|champignon|steinpilz|pfifferling|eierschwammerl|schwammerl|shiitake|kräuterseitling|morchel"
        r"|trüffel|maronenröhrling|enoki|portobello|mushroom|porcini|chanterelle|truffle|morel|oyster mushroom",
        r"trüffelpraline|schokotrüffel|chocolate truffle",
    ),
    _group(
        "onions",
        "Zwiebeln",
        "onions",
        r"zwiebel|schalotte|lauch|porree|onion|shallot|leek|scallion",
        r"knoblauch|bärlauch|schnittlauch",
    ),
    _group("garlic", "Knoblauch", "garlic", r"knoblauch|bärlauch|garlic"),
    _group("coriander", "Koriander", "coriander", r"koriander|coriander|cilantro"),
    _group("olives", "Oliven", "olives", r"olive", r"olivenöl|olive oil"),
    _group(
        "chili",
        "Scharfes (Chili)",
        "chili",
        r"chili|peperoncin|cayenne|jalapeñ|jalapen|habanero|sriracha|harissa|sambal|tabasco|gochujang|pul biber",
    ),
    _group(
        "alcohol",
        "Alkohol",
        "alcohol",
        r"wein\b|weißwein|rotwein|weisswein|sekt|prosecco|champagner|bier|rum\b|schnaps|wodka|vodka|whisk|cognac"
        r"|brandy|likör|grappa|amaretto|portwein|marsala|sherry|madeira|kirschwasser|obstler|gin\b|wine|beer"
        r"|liqueur|champagne",
        r"weintraube|weinbeere|weinstein|weinessig|weinblatt|weinblätter|rumaroma|bierhefe|alkoholfrei|grape"
        r"|wine vinegar|alcohol.free",
    ),
)

BY_KEY = {group.key: group for group in CATALOG}
ORDER = [group.key for group in CATALOG]

# A dislike of the whole names its parts as well
PARTS: dict[str, tuple[str, ...]] = {"meat": ("pork", "beef", "lamb", "poultry", "offal")}

# Ticked at once for "vegetarian" in the household's settings (the app knows no diets beyond this)
VEGETARIAN = ("meat", "fish", "crustaceans", "molluscs")


def suggest(name: str) -> list[str]:
    """The groups a product's name suggests, in catalogue order."""
    return list(_suggest(name.casefold()))


@lru_cache(maxsize=8192)
def _suggest(text: str) -> tuple[str, ...]:
    found = []
    for group in CATALOG:
        if group.pattern is None or not group.pattern.search(text):
            continue
        if group.unless is not None:
            # The exception only counts where it covers what the pattern matched
            rest = group.unless.sub(" ", text)
            if not group.pattern.search(rest):
                continue
        found.append(group.key)
    # A part of meat is meat
    if any(part in found for part in PARTS["meat"]) and "meat" not in found:
        found.append("meat")
        found.sort(key=ORDER.index)
    return tuple(found)


def covers(disliked: str, product_groups: set[str]) -> bool:
    """Whether someone who avoids ``disliked`` avoids a product of ``product_groups``."""
    return disliked in product_groups or any(part in product_groups for part in PARTS.get(disliked, ()))


def catalog(language: str) -> list[dict]:
    language = language if language in LANGUAGES else "en"
    return [
        {
            "key": group.key,
            "name": group.name(language),
            "allergen": group.allergen,
            "parts": list(PARTS.get(group.key, ())),
        }
        for group in CATALOG
    ]
