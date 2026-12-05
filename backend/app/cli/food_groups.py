"""Which food groups names fall into, to read through after the patterns changed.

    python -m app.cli.food_groups names.txt            every group with the names in it
    python -m app.cli.food_groups names.txt meat fish  only these groups

One name per line. Names in no group are left out.
"""

import sys
from pathlib import Path

from app.services import food_groups


def main(argv: list[str]) -> int:
    if not argv:
        print(__doc__.strip(), file=sys.stderr)
        return 2
    wanted = argv[1:] or food_groups.ORDER
    unknown = [key for key in wanted if key not in food_groups.BY_KEY]
    if unknown:
        print(f"No such food group: {', '.join(unknown)}", file=sys.stderr)
        return 2
    names = [line.strip() for line in Path(argv[0]).read_text(encoding="utf-8").splitlines() if line.strip()]
    found: dict[str, list[str]] = {key: [] for key in wanted}
    for name in names:
        for key in food_groups.suggest(name):
            if key in found:
                found[key].append(name)
    for key in wanted:
        print(f"## {key} ({len(found[key])})")
        for name in found[key]:
            print(name)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
