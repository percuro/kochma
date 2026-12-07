"""Food groups people avoid: the 14 allergens the EU requires to be declared, and what is often not liked.

A product belongs to the groups its name suggests until the household says otherwise
(Product.food_groups_set). Where a name leaves it open the patterns take the group: a nut allergy
is better warned about once too often than once too rarely. What a name plainly is not does not
count: a substitute ("veganes Hack") is no meat, "Kidneybohnen" are no kidneys. ``meat`` covers its
parts, so someone who eats no meat does not need to name pork, beef and chicken one by one.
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


# The patterns read names as ``suggest`` folds them: lower case, "ß" written "ss".
#
# A stem that is also part of other words is given the shape it has as a food: "hack" as a word or
# in "Hackfleisch" and "Rinderhack", not in "gehackt"; "kidney" not in "Kidneybohnen". Every wrong
# hit that was found is a line of tests/data/food_groups.tsv.

# Fish that is sold as a fillet or a steak: such a fillet is no meat
_FISH_CUT = (
    r"fisch|lachs|forellen?|zander|seelachs|kabeljau|dorsch|schollen?|pangasius|thunfisch|rotbarsch|barsch|saibling"
    r"|heilbutt|makrelen?|sardinen?|sardellen?|anchovis|herings?|matjes|wels|hecht|karpfen|doraden?|seeteufel"
    r"|tilapia|welsh?|aal|fish|salmon|tuna|swordfish|halibut|cod"
)
# What is cut like meat and is none
_PLANT_CUT = (
    r"orangen|grapefruit|zitronen|mandarinen|pomelo|limetten|mango|tomaten|paprika|blumenkohl|sellerie|kohlrabi"
    r"|kürbis|auberginen|zucchini|kraut|kohl|cauliflower|cabbage|celeriac|portobello|watermelon|eggplant"
)
# The flesh of a fruit, a nut or a sea animal
_FLESH = (
    r"frucht|kokos(?:nuss)?|kürbis|tomaten|oliven|avocado|mango|melonen|orangen|zitronen|paprika|pfirsich|nuss"
    r"|walnuss|krebs|krabben|muschel|fisch|hummer|thunfisch|lachs|jackfrucht|jackfruit|apfel|birnen|aprikosen"
    r"|pflaumen|kirsch|trauben|ananas|papaya|bananen"
)

CATALOG: tuple[FoodGroup, ...] = (
    # ----- Allergens (EU) -----
    _group(
        "gluten",
        "Gluten",
        "gluten",
        r"weizen|dinkel|roggen|gerste|hafer|emmer|einkorn|grünkern|kamut|mehl|griess|nudel|pasta|spaghetti"
        r"|penne|fusilli|farfalle|tagliatelle|lasagne|ravioli|tortellini|gnocchi|spätzle|brot(?!h)|brötchen|semmel"
        r"|brösel|panko|couscous|bulgur|seitan|teig|zwieback|keks|kuchen|toast(?!ed|ing)|baguette|croissant|knödel|malz"
        r"|wheat|spelt|\brye\b|barley|\boats?\b|oatmeal|flour|semolina|noodle|bread|\bbuns?\b|breadcrumb|cracker"
        r"|biscuit|macaroni",
        r"mandelmehl|kokosmehl|reismehl|maismehl|maisgriess|buchweizen\w*|kichererbsenmehl|kartoffelmehl"
        r"|johannisbrot\w*|sojamehl|guarkernmehl|leinmehl|leinsamenmehl|lupinenmehl|teffmehl|hirsemehl|quinoamehl"
        r"|tapiokamehl|pfeilwurzelmehl|kastanienmehl|haselnussmehl|nussmehl|erdmandelmehl|bananenmehl|maniokmehl"
        r"|stärkemehl|knochenmehl|fischmehl|senfmehl|reisnudel\w*|glasnudel\w*|zucchininudel\w*|konjaknudel\w*"
        r"|gemüsenudel\w*|glutenfrei\w*|almond flour|coconut flour|rice flour|corn ?flour|buckwheat( flour)?"
        r"|chickpea flour|gram flour|tapioca flour|potato flour|soy flour|cassava flour|millet flour|sorghum flour"
        r"|teff flour|nut flour|gluten.free|rice noodles?|glass noodles?|zucchini noodles?|shirataki noodles?"
        r"|kelp noodles?|schmalz|brotgewürz|kuchengewürz|lebkuchengewürz|pasta ?sauce|pasta ?sosse|antipast\w*"
        r"|sweetbreads?|breadfruit|wheat[- ]free|weizenfrei\w*",
        allergen=True,
    ),
    _group(
        "crustaceans",
        "Krebstiere",
        "crustaceans",
        r"garnele|shrimp|krabbe|hummer|languste|langustine|scampi|krebs|flusskrebs|gambas|prawn|lobster|crab"
        r"|crayfish|krill",
        r"crab ?apple\w*|imitation crab\w*|crab ?sticks?",
        allergen=True,
    ),
    _group(
        "eggs",
        "Eier",
        "eggs",
        _word("ei", "eier", "egg", "eggs")
        + r"|eier\b|hühnerei\b|wachtelei\b|eigelb|eiweiss|eiklar|eidotter|mayonnaise|mayo\b|eiernudel"
        r"|egg yolk|egg white|meringue|baiser|rührei|spiegelei|eierlikör|eggnog|vollei\b|eipulver",
        allergen=True,
    ),
    _group(
        "fish",
        "Fisch",
        "fish",
        r"fisch|lachs|thunfisch|forelle|kabeljau|dorsch|hering|matjes|sardine|sardelle|anchovi|makrele|zander"
        r"|seelachs|scholle|tilapia|pangasius|karpfen|saibling|heilbutt|rotbarsch|seehecht|seezunge|wolfsbarsch"
        r"|dorade|barsch|\bhecht|\baal\b|räucheraal|stockfisch|bacalhau|kaviar|surimi|fish|salmon|\btuna\b|trout"
        r"|\bcod\b|herring|anchov|mackerel|haddock|halibut|pollock|sea bass|\bsole\b|\bcarp\b|\beel\b|caviar"
        r"|worcester|imitation crab|crab ?sticks?|lebertran",
        r"tintenfisch\w*|lachsschinken|lammlachs\w*|schweinelachs\w*|crayfish|shellfish|cuttlefish|jellyfish|starfish|butterfisch",
        allergen=True,
    ),
    _group("peanuts", "Erdnüsse", "peanuts", r"erdnuss|erdnüss|peanut", allergen=True),
    _group(
        "soy",
        "Soja",
        "soy",
        r"soja|tofu|tempeh|edamame|\bmiso|shoyu|tamari\b|\bsoy|soya",
        allergen=True,
    ),
    _group(
        "milk",
        "Milch",
        "milk",
        r"milch|butter|sahne|rahm|obers\b|joghurt|jogurt|quark|topfen|käse|kase\b|mozzarella|parmesan|parmigiano"
        r"|pecorino|\bgrana\b|ricotta|mascarpone|feta|gouda|emmentaler|cheddar|camembert|brie\b|gorgonzola|halloumi"
        r"|burrata|crème fraîche|creme fraiche|schmand|kefir|molke|ghee|skyr|hüttenkäse|milk|cream|cheese|yogh?urt"
        r"|curd|whey|custard|pudding",
        r"kokosmilch|kokosnussmilch|hafermilch|mandelmilch|sojamilch|reismilch|dinkelmilch|cashewmilch|erbsenmilch"
        r"|haselnussmilch|lupinenmilch|nussmilch|pflanzenmilch|getreidemilch|milchsäure\w*|haferdrink|erdnussbutter"
        r"|kakaobutter|kokosbutter|sheabutter|apfelbutter|mandelbutter|mandelmus|cashewmus|butterbohne\w*"
        r"|buttersalat|butterkürbis|butterpilz\w*|butterfisch|butterrübe\w*|kokossahne|hafersahne|sojasahne"
        r"|pflanzensahne|sojajoghurt|soja-joghurt|kokosjoghurt|haferjoghurt|wasserkefir|weinstein|leberkäs\w*"
        r"|fleischkäs\w*|butternut\w*|butternuss\w*|puddingpulver|pudding-pulver|puddingreis|oberschale"
        r"|(?:coconut|oat|almond|soya?|rice|cashew|hemp|pea|nut|hazelnut|macadamia|plant|non-dairy)[- ]?milk"
        r"|(?:peanut|almond|cashew|nut|seed|sunflower|sunflower seed|sesame|apple|pumpkin|cocoa|coconut|hazelnut"
        r"|pecan|walnut|pistachio|soy|soynut) butter|(?:coconut|soya?|almond|oat|cashew) yogh?urt"
        r"|butter ?beans?|butter ?lettuce|butterhead\w*|buttercup\w*|butterfl\w+|coconut cream|cream of coconut"
        r"|creamed coconut|cream of tartar|creamed corn|cream.style corn|cream soda|creamy|bean curd|cheesecloth"
        r"|custard powder|custard apples?|pudding mix|instant pudding|black pudding|milk of magnesia",
        allergen=True,
    ),
    _group(
        "nuts",
        "Schalenfrüchte (Nüsse)",
        "tree nuts",
        r"nuss|nüsse|mandel|haselnuss|walnuss|cashew|pistazie|pekan|paranuss|macadamia|marzipan|nougat|nutella"
        r"|krokant|almond|hazelnut|walnut|pistachio|pecan|brazil nut|praline|\bnuts?\b",
        r"muskatnuss|muskat|erdnuss|erdnüss\w*|kokosnuss|kokosnüss\w*|kokos|peanuts?|nutmeg|coconuts?|erdmandel\w*"
        r"|nussschinken|kalbsnuss|schweinenuss|schweinsnuss|rindernuss|nussbutter|butternuss\w*|pine ?nuts?"
        r"|water chestnuts?|tiger ?nuts?",
        allergen=True,
    ),
    _group("celery", "Sellerie", "celery", r"sellerie|celery|celeriac|selleriesalz", allergen=True),
    _group("mustard", "Senf", "mustard", r"senf|mustard|dijon", allergen=True),
    _group("sesame", "Sesam", "sesame", r"sesam|tahin|sesame|gomasio", allergen=True),
    _group(
        "sulphites",
        "Sulfite",
        "sulphites",
        r"(?<!sch)wein\b|weisswein|rotwein|roséwein|weinessig|\bsekt\b|portwein|marsala|sherry|madeira|\bwine|sulfit|sulphit"
        r"|sulfite|sulphite|dörr|getrocknete aprikose|trockenobst|dried apricot",
        r"weintraube\w*|weinbeere\w*|weinstein|weinblatt|weinblätter\w*|grapes?|dörrfleisch",
        allergen=True,
    ),
    _group("lupin", "Lupinen", "lupin", r"lupin", allergen=True),
    _group(
        "molluscs",
        "Weichtiere",
        "molluscs",
        r"muschel|auster|tintenfisch|kalmar|calamar|oktopus|octopus|krake|sepia|\bschnecken?\b|weinbergschnecke"
        r"|escargot|mussel|\bclams?\b|oyster|squid|\bscallops?\b|snail|cuttlefish|abalone",
        r"muschelnudel\w*|austernpilz\w*|austernseitling\w*|oyster mushrooms?",
        allergen=True,
    ),
    # ----- Often not liked, or not eaten -----
    _group(
        "meat",
        "Fleisch",
        "meat",
        r"fleisch|\bhack\b|\bhack(?=fleisch|braten|bällchen|steak|epeter)"
        r"|(?:rinder|rinds|schweine|lamm|puten|hähnchen|hühner|kalbs|wild|bio|misch)[- ]?hack\b|\bgehacktes$"
        r"|faschiert|wurst|würst|\bfrankfurter(?:s|le)?$|\bwiener(?:le|li)?$|leberkäs|speck|steak|schnitzel"
        r"|\b(?:\w+(?<!ge)(?<!an)(?<!aus))?braten\w*"
        r"|(?:schweine|rinder|kalbs|lamm|hähnchen(?:brust)?|hühner(?:brust)?|puten(?:brust)?|enten(?:brust)?"
        r"|hirsch|reh|wild|kaninchen|hasen|lenden|brust)filets?|\bfilets?\b|filet(?:steak|spitzen|kopf)|gulasch"
        r"|kotelett|geschnetzeltes|frikadelle|\bbuletten?\b|cevapcici|kebab|\bdöner|gyros|\bhaxe|rippchen|mortadella"
        r"|lyoner|pastrami|\btatar\b|kaninchen|suppenknochen|markknochen|meat|\bmince\b|sausage|burger[- ]patt"
        r"|\bhamburgers?$|venison|rabbit|brisket|sirloin|tenderloin|spare ?ribs",
        rf"(?:{_FLESH})fleisch|fleischtomate\w*|fleischig\w*|(?:{_FISH_CUT})[- ]?(?:filets?|steaks?)"
        rf"|(?:{_PLANT_CUT})[- ]?(?:filets?|steaks?|schnitzel)|filets? vo[nm] (?:\w+ )?(?:{_FISH_CUT})"
        r"|(?:zum|zu|fürs|beim) (?:\w+ )?braten|coconut meat|crab ?meat|lobster meat|snail meat|nut ?meats?"
        r"|mincemeat|fruit mince|sweetmeats?|meaty|steakhouse|steak ?sauce|steak ?sosse|steakpfeffer|steak fries"
        r"|beef(?:steak)? tomato\w*|braten(?:wender|thermometer)",
    ),
    _group(
        "pork",
        "Schwein",
        "pork",
        r"schwein|speck|schinken|bacon|salami|chorizo|pancetta|guanciale|prosciutto|leberkäs|schmalz|kassler"
        r"|kasseler|mett\b|lardo|pork|\bham\b|\blard\b|lardon|pepperoni|cabanossi|krakauer|bratwurst|geselcht|krainer"
        r"|grammel|\bstelze",
        r"putenschinken|putenspeck|geflügelschinken|truthahnschinken|rinderschinken|turkey ham|butterschmalz"
        r"|pflanzenschmalz|gänseschmalz|entenschmalz|(?:grüne|rote|milde|scharfe|eingelegte|frische)n? pepperoni"
        r"|pepperonischote\w*",
    ),
    _group(
        "beef",
        "Rind",
        "beef",
        r"\brind(?:er|s|fleisch)\w*|\w+rind(?:fleisch|er\w+)|\brind\b|kalb|tafelspitz|roastbeef|bresaola|beef|veal"
        r"|\b(?:ober|unter)schale|\bschulterscherzel|\bhüferscherzel|\bbeinscheibe"
        r"|corned|ochsen(?!herz|auge)|oxtail|\bchuck\b",
        r"(?:lemon|lime|orange|citrus|bacon|pork|ham|parmesan|parmigiano|cheese|watermelon|melon|grapefruit|grated"
        r"|pared) rind|rind (?:of|from)|rinds\b|beef(?:steak)? tomato\w*",
    ),
    _group(
        "lamb",
        "Lamm",
        "lamb",
        r"(?<![fh])lamm|schaffleisch|\bschaf\b|lamb|mutton|hammel",
        r"lamb'?s[- ]lettuce|lamb'?s quarters?|lambrusco",
    ),
    _group(
        "poultry",
        "Geflügel",
        "poultry",
        r"huhn|hühn|hähnchen|hendl|poulet|\bputen?\b|\bputen\w+|truthahn|\bente\b|\benten\w*"
        r"|\w*(?:brat|wild|barbarie|flug|peking|mast)ente\b|\bgansl?\b|\w*(?:weihnachts|martins|brat|mast)gans\b"
        r"|gänse|geflügel|chicken|turkey|duck|goose|poultry|wachtel",
        r"hühnerei\w*|wachtelei\w*|gänseblümchen|gooseberr\w+|duck sauce|chicken eggs?|chicken of the woods"
        r"|hen of the woods",
    ),
    _group(
        "offal",
        "Innereien",
        "offal",
        r"(?<!k)leber|niere|kutteln|beuschel|bries\b|(?:kalbs|hühner|rinder|puten|schweine|hähnchen|enten|gänse|lamm)herz"
        r"|\bzunge\b|(?:rinder|rinds|kalbs|schweine|ochsen|lamm|pökel)zunge|blutwurst|blunz|\bliver|kidney|\btripe"
        r"|sweetbread|giblets|gizzard|black pudding"
        r"|(?:chicken|beef|duck|turkey|lamb|pork|calf|veal|ox)[- ]?(?:hearts?|tongues?)",
        r"leberkäs\w*|lebertran|nierenbohne\w*|kidney[- ]?(?:beans?|bohnen?)",
    ),
    _group(
        "mushrooms",
        "Pilze",
        "mushrooms",
        r"pilz|champignon|steinpilz|pfifferling|eierschwammerl|schwammerl|shiitake|kräuterseitling|morchel"
        r"|trüffel|maronenröhrling|enoki|portobello|mushroom|porcini|chanterelle|truffle|\bmorels?\b"
        r"|oyster mushroom",
        r"trüffelpraline\w*|schokotrüffel|chocolate truffles?",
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
        r"chili|chilli|\bchiles?\b|peperoncin|cayenne|jalapeñ|jalapen|habanero|sriracha|harissa|sambal|tabasco"
        r"|gochujang|pul biber|peperoni|pfefferoni|pepperonischote\w*"
        r"|(?:grüne|rote|milde|scharfe|eingelegte|frische)n? pepperoni",
    ),
    _group(
        "alcohol",
        "Alkohol",
        "alcohol",
        r"(?<!sch)wein\b|weisswein|rotwein|\bsekt\b|prosecco|champagner|\bbier|bier\b|\brum\b"
        r"|(?:stroh|jamaika|inländer)[- ]?rum\b|schnaps|wodka|vodka|whisk(?:e?y|ies)|cognac|brandy|likör|grappa"
        r"|amaretto|portwein|marsala|sherry|madeira|kirschwasser|obstler|\bgin\b|\bwine|\bbeer|liqueur|champagne",
        r"weintraube\w*|weinbeere\w*|weinstein|weinblatt|weinblätter\w*|[\w-]*essig|[\w-]+ vinegar|rumaroma|bierhefe"
        r"|bierschinken|bierwurst|malzbier|alkoholfrei\w*|grapes?|alcohol.free|non-alcoholic \w+|root beer"
        r"|ginger beer",
    ),
)

BY_KEY = {group.key: group for group in CATALOG}
ORDER = [group.key for group in CATALOG]

# A dislike of the whole names its parts as well
PARTS: dict[str, tuple[str, ...]] = {"meat": ("pork", "beef", "lamb", "poultry", "offal")}

# What comes from an animal: a substitute, or a seasoning named after a dish, is none of these
ANIMAL = frozenset({"meat", "pork", "beef", "lamb", "poultry", "offal", "fish", "crustaceans", "molluscs"})

# What a substitute is made of, and what it is shaped like ("Sojaschnitzel", "tofu sausage")
_PLANT_BASE = (
    r"tofu|seitan|soja|soya?|tempeh|lupinen|erbsen|jackfruit|gemüse|grünkern|linsen|kichererbsen|hafer|quinoa"
    r"|getreide|veggie|vegi|sonnenblumen"
)
_MEAT_SHAPE = (
    r"hack|wurst|würst\w*|schnitzel|steaks?|bratling\w*|burger|filets?|gulasch|geschnetzeltes|frikadelle\w*"
    r"|bulette\w*|bällchen|bolognese|nuggets?|schinken|speck|salami|aufschnitt|leberwurst|braten|gyros|kebab"
    r"|döner|medaillons?|sausages?|bacon|mince|meatballs?|chorizo|patt(?:y|ies)|chicken|beef|fleisch|meat"
)
_SUBSTITUTE = re.compile(
    r"vegan|vegetari|veggie|\bvegi\b|pflanzlich|pflanzenbasiert|plant[- ]based|fleischlos|fleischfrei|meatless"
    r"|meat[- ]free|ersatz|substitute|\balternative"
    rf"|\b(?:{_PLANT_BASE})[- ]?(?:{_MEAT_SHAPE})\b"
)
# Named after what it seasons: "Hähnchengewürz", "poultry seasoning", "steak rub"
_SEASONING = re.compile(r"gewürz(?:e|mischung|salz)?\b|würzer\b|\bfix für\b|seasoning|\brub\b|spice (?:mix|blend)")
_NO_MILK_NO_EGGS = re.compile(r"vegan|pflanzlich|pflanzenbasiert|plant[- ]based")
_NO_MILK = re.compile(
    r"milchfrei|dairy[- ]free|non[- ]dairy|(?:milch|sahne|käse|butter|joghurt|rahm)[- ]?(?:ersatz|alternative)"
    r"|(?:milk|cream|cheese|butter|yogh?urt) (?:substitute|alternative|replacement)"
)
_NO_EGGS = re.compile(r"\beifrei|egg[- ]free|ei[- ]?ersatz|eiersatz|egg (?:substitute|replacer|replacement)")
# "Butter oder Margarine", "chicken or vegetable broth", "Butter/Margarine": each is looked at by itself
_ALTERNATIVES = re.compile(r"\s+(?:oder|or|bzw\.?|und/oder|and/or)\s+|\s*/\s*")
_PEPPER_BESIDE_CHILI = re.compile(
    r"((?:chili|chilli|peperoni|pfefferoni|jalape\w+)\w*\s*(?:\s(?:oder|or|bzw\.?)\s|/)\s*)pepperoni"
)


def suggest(name: str) -> list[str]:
    """The groups a product's name suggests, in catalogue order."""
    return list(_suggest(name.casefold()))


def is_substitute(name: str) -> bool:
    """Whether the name says it stands in for meat or fish: "veganes Hack", "vegetarische Würstchen",
    "Sojaschnitzel". Someone who avoids minced meat does not avoid these."""
    return bool(_SUBSTITUTE.search(name.casefold()))


@lru_cache(maxsize=8192)
def _suggest(text: str) -> tuple[str, ...]:
    found: set[str] = set()
    # "Chili oder Pepperoni": next to a chili it is the pepper, not the sausage
    text = _PEPPER_BESIDE_CHILI.sub(r"\1peperoni", text)
    # Of alternatives every one counts: with "butter or margarine" there may be butter
    for part in _ALTERNATIVES.split(text):
        found |= _of_one(part)
    # A part of meat is meat
    if any(part in found for part in PARTS["meat"]):
        found.add("meat")
    return tuple(key for key in ORDER if key in found)


def _of_one(text: str) -> set[str]:
    """The groups of one food, by its name."""
    never: set[str] = set()
    if _SUBSTITUTE.search(text) or _SEASONING.search(text):
        never |= ANIMAL
    if _NO_MILK_NO_EGGS.search(text):
        never |= {"milk", "eggs"}
    if _NO_MILK.search(text):
        never.add("milk")
    if _NO_EGGS.search(text):
        never.add("eggs")
    found = set()
    for group in CATALOG:
        if group.key in never or group.pattern is None or not group.pattern.search(text):
            continue
        if group.unless is not None:
            # The exception only counts where it covers what the pattern matched
            rest = group.unless.sub(" ", text)
            if not group.pattern.search(rest):
                continue
        found.add(group.key)
    return found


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
