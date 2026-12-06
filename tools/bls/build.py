"""Build the extract of the German food composition table (BLS 4.0) that the app ships.

    python tools/bls/build.py <BLS_4_0_Daten_2025_DE.xlsx> [backend/app/data/bls.tsv.gz]

The table is published by the Max Rubner-Institut under CC BY 4.0 (https://blsdb.de); download
"BLS-Daten" there and unpack it outside this repository. Of its 138 components per food the app
keeps eight, the ones a food label carries, per 100 g of the edible part:

    code  German name  English name  kcal  protein  fat  saturated fat  carbohydrate  sugar  fibre  salt

Values are rounded to two decimals (energy to whole kilocalories); traces and amounts below the
limit of detection ("TR", "<LOD", "<LOQ") become 0, and an empty field is a value the table does
not have ("-").

One correction is applied, the one the publisher's own errata call for (Errata BLS 4.0, August
2026, section 3): in version 4.0 the energy of 411 foods counts their oligosaccharides twice, by
2 kcal per gram on top of the 4 kcal they have as carbohydrate. The extract takes those 2 kcal per
gram of OLSAC off again. Version 4.1 is announced to carry the corrected values: when building
from it, set ENERGY_COUNTS_OLSAC_TWICE to False. Nothing else is changed.

The file is read with the standard library only: an .xlsx file is a ZIP of XML.
"""

import gzip
import re
import sys
import zipfile
from pathlib import Path
from xml.etree import ElementTree

MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
# Component codes of the table, in the order of the extract's columns
COMPONENTS = ("ENERCC", "PROT625", "FAT", "FASAT", "CHO", "SUGAR", "FIBT", "NACL")
EXPECTED_AT_LEAST = 7000
# BLS 4.0 only, see above
ENERGY_COUNTS_OLSAC_TWICE = True
OLSAC_KCAL_PER_GRAM = 2
# What the table writes instead of a number: no value, and amounts too small to measure
NO_VALUE = {"", "-"}
NEXT_TO_NOTHING = {"TR", "<LOD", "<LOQ", "<LOD or <LOQ"}


def _column(reference: str) -> int:
    number = 0
    for letter in re.match(r"[A-Z]+", reference).group(0):
        number = number * 26 + ord(letter) - 64
    return number - 1


def rows(path: Path):
    """The rows of the first sheet, each a list of texts."""
    with zipfile.ZipFile(path) as archive:
        strings = []
        if "xl/sharedStrings.xml" in archive.namelist():
            with archive.open("xl/sharedStrings.xml") as shared:
                for item in ElementTree.parse(shared).getroot().findall(f"{{{MAIN}}}si"):
                    strings.append("".join(text.text or "" for text in item.iter(f"{{{MAIN}}}t")))
        with archive.open("xl/worksheets/sheet1.xml") as sheet:
            for _, row in ElementTree.iterparse(sheet):
                if row.tag != f"{{{MAIN}}}row":
                    continue
                values: dict[int, str] = {}
                for cell in row.findall(f"{{{MAIN}}}c"):
                    value = cell.find(f"{{{MAIN}}}v")
                    if cell.get("t") == "s" and value is not None:
                        text = strings[int(value.text)]
                    elif cell.get("t") == "inlineStr":
                        text = "".join(part.text or "" for part in cell.iter(f"{{{MAIN}}}t"))
                    else:
                        text = value.text if value is not None and value.text else ""
                    values[_column(cell.get("r"))] = text
                yield [values.get(index, "") for index in range(max(values) + 1)] if values else []
                row.clear()


def _number(text: str, digits: int) -> str:
    text = text.strip()
    if text in NO_VALUE:
        return ""
    if text in NEXT_TO_NOTHING:
        return "0"
    value = round(float(text), digits)
    if digits == 0:
        return str(int(value))
    return f"{value:.{digits}f}".rstrip("0").rstrip(".")


def _name(text: str) -> str:
    return " ".join(text.split())


def build(source: Path, target: Path) -> tuple[int, int]:
    table = rows(source)
    head = next(table)
    if head[:3] != ["BLS Code", "Lebensmittelbezeichnung", "Food name"]:
        raise SystemExit(f"Not the BLS table: its first columns are {head[:3]}")
    columns = {title.split(" ")[0]: index for index, title in enumerate(head) if title.endswith("/100g]")}
    missing = [code for code in (*COMPONENTS, "OLSAC") if code not in columns]
    if missing:
        raise SystemExit(f"The table has no column for {', '.join(missing)}")
    lines = []
    corrected = 0
    for row in table:
        row = row + [""] * (len(head) - len(row))
        if not row[0].strip():
            continue
        values = [_number(row[columns[code]], 0 if code == "ENERCC" else 2) for code in COMPONENTS]
        doubled = _number(row[columns["OLSAC"]], 4) if ENERGY_COUNTS_OLSAC_TWICE else ""
        if values[0] and doubled and float(doubled) > 0:
            energy = float(row[columns["ENERCC"]]) - OLSAC_KCAL_PER_GRAM * float(doubled)
            values[0] = str(int(round(energy)))
            corrected += 1
        lines.append("\t".join([row[0].strip(), _name(row[1]), _name(row[2]), *values]))
    if len(lines) < EXPECTED_AT_LEAST:
        raise SystemExit(f"Only {len(lines)} foods: is this the whole table?")
    lines.sort()
    # No file name and no time in the archive: the same table gives the same file
    with target.open("wb") as raw, gzip.GzipFile(filename="", mode="wb", fileobj=raw, mtime=0) as out:
        out.write(("\n".join(lines) + "\n").encode("utf-8"))
    return len(lines), corrected


if __name__ == "__main__":
    if len(sys.argv) < 2:
        raise SystemExit(__doc__)
    here = Path(__file__).resolve().parents[2]
    destination = Path(sys.argv[2]) if len(sys.argv) > 2 else here / "backend" / "app" / "data" / "bls.tsv.gz"
    count, corrected = build(Path(sys.argv[1]), destination)
    print(f"{count} foods written to {destination} ({destination.stat().st_size // 1024} kB)")
    print(f"Energy corrected for {corrected} foods with oligosaccharides")
