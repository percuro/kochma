"""How fast the pages load with a large household: not a test, run by hand before and after a change.

    ../.venv/bin/python -m tests.bench            400 recipes, 300 products, 600 pantry entries …
    ../.venv/bin/python -m tests.bench --small    a tenth of that, to try the script

Fills a household through the API (as people would), in an SQLite file with the pragmas of the
app, then times each GET a page makes: the median and the slowest of 20 calls, and the size of
the answer.
"""

import argparse
import statistics
import tempfile
import time
from datetime import timedelta
from pathlib import Path

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.db.database import Base, configure_sqlite
from tests.support import ApiTestEnvironment, accept

UNITS = ["g", "ml", "Stück", "EL", "TL", "kg", "l", "Prise", "Dose", "Becher"]
WORDS = [
    "Tomaten",
    "Zwiebel",
    "Knoblauch",
    "Karotte",
    "Sellerie",
    "Lauch",
    "Paprika",
    "Zucchini",
    "Erdäpfel",
    "Reis",
    "Linsen",
    "Bohnen",
    "Kichererbsen",
    "Mehl",
    "Zucker",
    "Butter",
    "Milch",
    "Obers",
    "Topfen",
    "Joghurt",
    "Käse",
    "Eier",
    "Speck",
    "Huhn",
    "Rind",
    "Schwein",
    "Lachs",
    "Thunfisch",
    "Spinat",
    "Kohl",
]


def products(count: int) -> list[str]:
    names = []
    for index in range(count):
        word = WORDS[index % len(WORDS)]
        names.append(word if index < len(WORDS) else f"{word} Sorte {index // len(WORDS)}")
    return names


def fill(env: ApiTestEnvironment, scale: float) -> tuple[object, str, int]:
    env.create_user("alex", display_name="Alex", role="admin")
    alex = env.client("alex")
    group = alex.post("/v1/groups", json={"name": "Groß", "language": "de"}).json()
    base = f"/v1/groups/{group['id']}"
    invite = alex.post(f"{base}/invites").json()
    accept(env.client(None), invite["url"], username="sam", display_name="Sam", password="sicheres-passwort-123")

    names = products(int(300 * scale))
    started = time.perf_counter()
    recipe_ids = []
    for number in range(int(400 * scale)):
        lines = [
            {
                "text": f"{(number + k) % 9 + 1}{'00' if UNITS[(number + k) % 3] in ('g', 'ml') else ''} "
                f"{UNITS[(number + k) % 3]} {names[(number * 7 + k * 13) % len(names)]}",
                "section": "Sauce" if k >= 7 else None,
            }
            for k in range(10)
        ]
        recipe = alex.post(
            f"{base}/recipes",
            json={
                "title": f"Rezept {number}",
                "servings": 4,
                "prep_minutes": 10 + number % 50,
                "tags": [["schnell"], ["vegetarisch"], ["Brot", "Ofen"], []][number % 4],
                "ingredients": lines,
                "steps": [f"Schritt {k}: alles gut verrühren und {k * 5} Minuten ziehen lassen." for k in range(6)],
            },
        )
        assert recipe.status_code == 201, recipe.text
        recipe_ids.append(recipe.json()["id"])
    print(f"{len(recipe_ids)} recipes in {time.perf_counter() - started:.1f} s")

    started = time.perf_counter()
    today = env.today
    for number in range(int(600 * scale)):
        name = names[number % len(names)]
        unit = UNITS[number % 3]
        amount = 500 if unit in ("g", "ml") else 2
        best_before = (today + timedelta(days=(number % 40) - 5)).isoformat()
        response = alex.post(
            f"{base}/pantry/purchase", json={"text": f"{amount} {unit} {name}", "best_before": best_before}
        )
        if response.status_code == 422:
            # A unit the product is not counted in: book it in its own unit
            response = alex.post(f"{base}/pantry/purchase", json={"text": f"{name}", "best_before": best_before})
        assert response.status_code == 200, response.text
    pantry = alex.get(f"{base}/pantry").json()
    counted = [p for p in pantry["products"] if p["total"] not in (None, "0")]
    for number in range(int(1400 * scale)):
        product = counted[number % len(counted)]
        alex.post(f"{base}/pantry/consume", json={"product_id": product["product"]["id"], "amount": "1/10"})
    print(f"pantry in {time.perf_counter() - started:.1f} s")

    slots = alex.get(f"{base}/meal-slots").json()
    monday = today - timedelta(days=today.weekday())
    for week in range(-8, 4):
        for day in range(7):
            for slot in slots:
                alex.post(
                    f"{base}/plan/entries",
                    json={
                        "day": (monday + timedelta(days=week * 7 + day)).isoformat(),
                        "slot_id": slot["id"],
                        "kind": "recipe",
                        "recipe_id": recipe_ids[(week * 14 + day * 2 + slot["id"]) % len(recipe_ids)],
                    },
                )
    for number in range(int(60 * scale)):
        alex.post(f"{base}/shopping", json={"text": f"{number % 5 + 1} {names[(number * 11) % len(names)]}"})
    # Two children who avoid things (from 0.7 on; older versions have no eaters)
    for name, items in (
        ("Emma", [{"food_group": "nuts", "level": "allergy"}, {"food_group": "mushrooms"}, {"food_group": "onions"}]),
        ("Ben", [{"food_group": "meat"}, {"food_group": "fish"}, {"food_group": "garlic"}]),
    ):
        child = alex.post(f"{base}/eaters", json={"name": name})
        if child.status_code == 201:
            alex.put(f"{base}/eaters/{child.json()['id']}/dislikes", json={"items": items})
    return alex, base, recipe_ids[len(recipe_ids) // 2]


def measure(client, path: str, rounds: int, body: dict | None = None) -> tuple[float, float, int]:
    """Times a GET, or with ``body`` a POST that saves nothing."""
    times = []
    size = 0
    for _ in range(rounds):
        started = time.perf_counter()
        response = client.get(path) if body is None else client.post(path, json=body)
        times.append((time.perf_counter() - started) * 1000)
        assert response.status_code == 200, (path, response.text)
        size = len(response.content)
    return statistics.median(times), max(times), size


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--small", action="store_true")
    parser.add_argument("--rounds", type=int, default=20)
    args = parser.parse_args()

    env = ApiTestEnvironment()
    with tempfile.TemporaryDirectory() as directory:
        # A file, like the app has, instead of the tests' in-memory database
        env.engine.dispose()
        env.engine = create_engine(
            f"sqlite:///{Path(directory) / 'bench.db'}", connect_args={"check_same_thread": False, "timeout": 30}
        )
        configure_sqlite(env.engine)
        Base.metadata.create_all(env.engine)
        env.SessionLocal = sessionmaker(bind=env.engine, autoflush=False)
        try:
            client, base, recipe = fill(env, 0.1 if args.small else 1.0)
            pages = {
                "recipes": f"{base}/recipes",
                "recipe": f"{base}/recipes/{recipe}",
                "plan (week)": f"{base}/plan",
                "plan suggestions": f"{base}/plan/suggestions",
                "pantry": f"{base}/pantry",
                "pantry log": f"{base}/pantry/log",
                "shopping": f"{base}/shopping",
                "products": f"{base}/products",
                "group": base,
                "export": f"{base}/export.json",
            }
            print(f"\n{'GET':<18}{'median ms':>10}{'max ms':>10}{'kB':>9}")
            for name, path in pages.items():
                median, slowest, size = measure(client, path, args.rounds)
                print(f"{name:<18}{median:>10.1f}{slowest:>10.1f}{size / 1024:>9.1f}")
            # "Suggest a week" (from 1.1 on): a free week ahead, every meal of the day
            slots = [slot["id"] for slot in client.get(f"{base}/meal-slots").json()]
            start = env.today + timedelta(days=35 - env.today.weekday())
            asked = {"start": start.isoformat(), "end": (start + timedelta(days=6)).isoformat(), "slot_ids": slots}
            if client.post(f"{base}/plan/proposal", json=asked).status_code == 200:
                median, slowest, size = measure(client, f"{base}/plan/proposal", args.rounds, asked)
                print(f"{'week proposal':<18}{median:>10.1f}{slowest:>10.1f}{size / 1024:>9.1f}")
        finally:
            env.close()


if __name__ == "__main__":
    main()
