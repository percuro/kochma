"""How catalogue recipes are named, and the licences they come with."""

# "wb-en-1234-de": the German translation of an English recipe
CATALOG_ID = r"^(?:wb-(?:de|en)-\d{1,12}|wb-en-\d{1,12}-de|own-[a-z0-9]+(?:-[a-z0-9]+)*)$"

LICENSE_URLS = {
    "CC BY-SA 4.0": "https://creativecommons.org/licenses/by-sa/4.0/",
    "CC BY-SA 3.0": "https://creativecommons.org/licenses/by-sa/3.0/",
    "CC BY 4.0": "https://creativecommons.org/licenses/by/4.0/",
    "CC BY 3.0": "https://creativecommons.org/licenses/by/3.0/",
    "CC BY 2.0": "https://creativecommons.org/licenses/by/2.0/",
    "CC BY-SA 2.0": "https://creativecommons.org/licenses/by-sa/2.0/",
    "CC BY-SA 2.5": "https://creativecommons.org/licenses/by-sa/2.5/",
    "CC0 1.0": "https://creativecommons.org/publicdomain/zero/1.0/",
    "CC0": "https://creativecommons.org/publicdomain/zero/1.0/",
}


def license_url(name: str | None) -> str | None:
    return LICENSE_URLS.get(name or "")
