"""Suggest a week: which recipe each free meal gets, why, and what stays out."""

import json
import unittest
from datetime import date
from types import SimpleNamespace
from unittest import mock

from app.models.ai_usage import AiUsage
from app.services import recipe_ai
from app.services.plan_ai import AiWish
from tests.support import GroupSetupMixin

# The test clock's today is Tuesday, 24 November 2026
MONDAY = "2026-11-23"
TODAY = "2026-11-24"
TOMORROW = "2026-11-25"
SUNDAY = "2026-11-29"
NEXT_MONDAY = "2026-11-30"


class ProposalTests(GroupSetupMixin, unittest.TestCase):
    def setUp(self):
        super().setUp()
        slots = self.alex.get(f"{self.base}/meal-slots").json()
        self.breakfast = next(slot for slot in slots if slot["kind"] == "breakfast")
        self.lunch, self.dinner = [slot for slot in slots if slot["kind"] == "main"]

    # ----- helpers -----

    def recipe(self, title: str, lines: tuple[str, ...] = (), **fields) -> dict:
        body = {"title": title, "servings": 4, "ingredients": [{"text": line} for line in lines], "steps": [], **fields}
        response = self.alex.post(f"{self.base}/recipes", json=body)
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()

    def recipes(self, *titles: str) -> dict[str, int]:
        return {title: self.recipe(title)["id"] for title in titles}

    def bought(self, text: str, **fields) -> None:
        response = self.alex.post(f"{self.base}/pantry/purchase", json={"text": text, **fields})
        self.assertEqual(response.status_code, 200, response.text)

    def plan(self, day: str, recipe_id: int, slot_id: int | None = None) -> dict:
        body = {"day": day, "kind": "recipe", "recipe_id": recipe_id, "slot_id": slot_id or self.dinner["id"]}
        response = self.alex.post(f"{self.base}/plan/entries", json=body)
        self.assertEqual(response.status_code, 201, response.text)
        return response.json()

    def cooked(self, recipe_id: int, on: date) -> None:
        today, self.env.today = self.env.today, on
        response = self.alex.post(f"{self.base}/recipes/{recipe_id}/cooked", json={})
        self.env.today = today
        self.assertEqual(response.status_code, 200, response.text)

    def propose(self, start: str = MONDAY, end: str = SUNDAY, slots: list[dict] | None = None, **body) -> dict:
        slot_ids = [slot["id"] for slot in slots or [self.dinner]]
        response = self.alex.post(
            f"{self.base}/plan/proposal", json={"start": start, "end": end, "slot_ids": slot_ids, **body}
        )
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def titles(self, proposal: dict) -> list[str]:
        return [item["recipe"]["title"] for item in proposal["items"]]

    def codes(self, item: dict) -> list[str]:
        return [reason["code"] for reason in item["reasons"]]

    def item(self, proposal: dict, title: str) -> dict:
        return next(item for item in proposal["items"] if item["recipe"]["title"] == title)

    # ----- which days, which meals -----

    def test_every_free_dinner_from_today_gets_a_recipe_and_none_twice(self):
        self.recipes(*"ABCDEFGH")
        proposal = self.propose()
        # Monday is over: Tuesday to Sunday
        self.assertEqual([item["day"] for item in proposal["items"]], [f"2026-11-{day}" for day in range(24, 30)])
        self.assertEqual({item["slot_id"] for item in proposal["items"]}, {self.dinner["id"]})
        self.assertEqual(len(set(self.titles(proposal))), 6)
        self.assertEqual(proposal["open"], [])
        self.assertEqual({item["servings"] for item in proposal["items"]}, {4})
        self.assertEqual({item["servings"] for item in self.propose(servings=2)["items"]}, {2})
        # Nothing was saved
        self.assertEqual(self.alex.get(f"{self.base}/plan").json()["entries"], [])

    def test_meals_that_are_planned_stay_and_their_recipes_are_not_proposed_again(self):
        ids = self.recipes("A", "B", "C")
        self.plan(TOMORROW, ids["A"])
        proposal = self.propose(TODAY, "2026-11-26")
        self.assertEqual([item["day"] for item in proposal["items"]], [TODAY, "2026-11-26"])
        self.assertEqual(sorted(self.titles(proposal)), ["B", "C"])
        # A note in the meal takes it as well; another meal of the day does not
        self.alex.post(
            f"{self.base}/plan/entries",
            json={"day": TODAY, "kind": "note", "note": "Essen gehen", "slot_id": self.dinner["id"]},
        )
        self.assertEqual([item["day"] for item in self.propose(TODAY, TODAY)["items"]], [])
        self.assertEqual(len(self.propose(TODAY, TODAY, [self.lunch])["items"]), 1)

    def test_too_few_recipes_leave_meals_open(self):
        self.recipes("A", "B")
        proposal = self.propose(TODAY, "2026-11-27")
        self.assertEqual(len(proposal["items"]), 2)
        self.assertEqual(
            proposal["open"],
            [{"day": "2026-11-26", "slot_id": self.dinner["id"]}, {"day": "2026-11-27", "slot_id": self.dinner["id"]}],
        )

    def test_a_meal_gets_recipes_that_suit_it(self):
        self.recipe("Müsli", meals=["breakfast"])
        self.recipe("Porridge", meals=["breakfast", "snack"])
        self.recipe("Gulasch")
        self.recipe("Dal", meals=["main"])
        proposal = self.propose(TODAY, TOMORROW, [self.dinner, self.breakfast])
        by_slot: dict[int, list[str]] = {}
        for item in proposal["items"]:
            by_slot.setdefault(item["slot_id"], []).append(item["recipe"]["title"])
        self.assertEqual(sorted(by_slot[self.breakfast["id"]]), ["Müsli", "Porridge"])
        # A recipe that says nothing counts as a main meal
        self.assertEqual(sorted(by_slot[self.dinner["id"]]), ["Dal", "Gulasch"])
        # In the order of the day: breakfast before dinner
        self.assertEqual([item["slot_id"] for item in proposal["items"][:2]], [self.breakfast["id"], self.dinner["id"]])

    def test_the_stretch_and_the_meals_are_checked(self):
        def post(**body):
            return self.alex.post(f"{self.base}/plan/proposal", json=body)

        slot = [self.dinner["id"]]
        self.assertEqual(post(start=SUNDAY, end=MONDAY, slot_ids=slot).status_code, 422)
        self.assertEqual(post(start=MONDAY, end="2026-12-07", slot_ids=slot).json()["detail"]["code"], "range_invalid")
        self.assertEqual(post(start=MONDAY, end="2026-12-06", slot_ids=slot).status_code, 200)
        self.assertEqual(post(start=MONDAY, end=SUNDAY, slot_ids=[]).status_code, 422)
        self.assertEqual(post(start=MONDAY, end=SUNDAY, slot_ids=[99999]).status_code, 404)
        # A week that is over proposes nothing
        self.recipes("A")
        self.assertEqual(self.propose("2026-11-16", "2026-11-22")["items"], [])

    # ----- what speaks for a recipe -----

    def test_what_runs_out_is_used_up_first_and_only_once(self):
        self.bought("200 g Spinat", best_before=TOMORROW)
        self.recipe("Dal", ("150 g Spinat",))
        self.recipe("Spinatknödel", ("200 g Spinat",))
        self.recipes("A", "B", "C")
        proposal = self.propose(TODAY, "2026-11-26")
        first = proposal["items"][0]
        self.assertIn(first["recipe"]["title"], ("Dal", "Spinatknödel"))
        self.assertEqual(first["reasons"][0], {"code": "uses_soon", "names": ["Spinat"], **self.blank("names")})
        self.assertEqual(first["cover"]["uses_soon"], ["Spinat"])
        # The other spinach recipe may follow, but no longer because of the spinach
        for item in proposal["items"][1:]:
            self.assertNotIn("uses_soon", self.codes(item))

    def blank(self, *given: str) -> dict:
        return {key: None for key in ("names", "days", "minutes", "rating", "cents") if key not in given}

    def test_what_the_pantry_covers_comes_before_what_needs_shopping(self):
        self.bought("1 kg Linsen")
        self.recipe("Linsensuppe", ("200 g Linsen",))
        for title in "ABC":
            self.recipe(title, ("500 g Topfen",))
            self.alex.patch(f"{self.base}/products/{self.product('Topfen')}", json={"tracked": True})
        for seed in range(5):
            proposal = self.propose(TODAY, TODAY, seed=seed)
            self.assertEqual(self.titles(proposal), ["Linsensuppe"])
            self.assertIn("all_there", self.codes(proposal["items"][0]))

    def product(self, name: str) -> int:
        return next(p["id"] for p in self.alex.get(f"{self.base}/products").json() if p["name"] == name)

    def test_what_the_household_likes_comes_first_and_says_so(self):
        ids = self.recipes("Lasagne", "A", "B")
        self.alex.put(f"{self.base}/recipes/{ids['Lasagne']}/rating", json={"stars": 5})
        self.sam.put(f"{self.base}/recipes/{ids['Lasagne']}/rating", json={"stars": 4})
        self.alex.put(f"{self.base}/recipes/{ids['A']}/rating", json={"stars": 1})
        for seed in range(5):
            proposal = self.propose(TODAY, TOMORROW, seed=seed)
            self.assertEqual(self.titles(proposal), ["Lasagne", "B"])
        liked = self.item(proposal, "Lasagne")
        self.assertEqual(liked["reasons"], [{"code": "liked", "rating": 4.5, **self.blank("rating")}])

    def test_what_was_cooked_lately_waits_and_what_was_not_for_long_says_so(self):
        ids = self.recipes("Vorige Woche", "Im Sommer", "Nie")
        self.cooked(ids["Vorige Woche"], date(2026, 11, 20))
        self.cooked(ids["Im Sommer"], date(2026, 8, 1))
        for seed in range(5):
            proposal = self.propose(TODAY, TOMORROW, seed=seed)
            self.assertEqual(sorted(self.titles(proposal)), ["Im Sommer", "Nie"])
        self.assertEqual(self.item(proposal, "Im Sommer")["reasons"][0]["code"], "long_ago")
        self.assertGreaterEqual(self.item(proposal, "Im Sommer")["reasons"][0]["days"], 115)
        self.assertEqual(self.codes(self.item(proposal, "Nie")), ["never"])
        # With nothing else left it is proposed all the same
        self.assertEqual(len(self.propose(TODAY, "2026-11-26")["items"]), 3)

    def test_a_recipe_planned_next_week_waits_this_week(self):
        ids = self.recipes("A", "B")
        self.plan(NEXT_MONDAY, ids["A"])
        for seed in range(5):
            self.assertEqual(self.titles(self.propose(TODAY, TODAY, seed=seed)), ["B"])

    def test_a_working_day_gets_what_is_quick(self):
        self.recipe("Schnell", prep_minutes=10, cook_minutes=15)
        self.recipe("Braten", prep_minutes=30, cook_minutes=120)
        for seed in range(5):
            # Tuesday, then Saturday
            self.assertEqual(self.titles(self.propose(TODAY, TODAY, seed=seed)), ["Schnell"])
        quick = self.propose(TODAY, TODAY)["items"][0]
        self.assertEqual(quick["reasons"], [{"code": "quick", "minutes": 25, **self.blank("minutes")}])
        saturday = self.propose("2026-11-28", "2026-11-28")["items"][0]
        self.assertNotIn("quick", self.codes(saturday))

    def test_not_the_same_kind_two_days_running(self):
        self.recipe("Spaghetti", tags=["Nudeln"])
        self.recipe("Penne", tags=["Nudeln"])
        self.recipe("Curry", tags=["Reis"])
        self.recipe("Risotto", tags=["Reis"])
        for seed in range(8):
            proposal = self.propose(TODAY, "2026-11-27", seed=seed)
            tags = [item["recipe"]["tags"][0] for item in proposal["items"]]
            self.assertTrue(all(a != b for a, b in zip(tags, tags[1:], strict=False)), tags)

    # ----- who eats with us -----

    def dislikes(self, name: str, level: str, group: str) -> None:
        eater = next(e for e in self.alex.get(f"{self.base}/eaters").json() if e["name"] == name)
        response = self.alex.put(
            f"{self.base}/eaters/{eater['id']}/dislikes", json={"items": [{"food_group": group, "level": level}]}
        )
        self.assertEqual(response.status_code, 200, response.text)

    def test_an_allergy_rules_a_recipe_out_and_a_dislike_holds_it_back(self):
        self.recipe("Pilzrisotto", ("300 g Champignons",))
        self.recipe("Fischsuppe", ("400 g Lachs",))
        self.recipes("A", "B")
        self.dislikes("Sam", "allergy", "mushrooms")
        self.dislikes("Alex", "dislike", "fish")
        for seed in range(5):
            proposal = self.propose(TODAY, TOMORROW, seed=seed)
            self.assertEqual(sorted(self.titles(proposal)), ["A", "B"])
            self.assertEqual(self.codes(proposal["items"][0]), ["suits_all"])
        # The disliked one comes when nothing else is left, the allergy never
        longer = self.propose(TODAY, "2026-11-27")
        self.assertEqual(sorted(self.titles(longer)), ["A", "B", "Fischsuppe"])
        self.assertEqual(len(longer["open"]), 1)
        self.assertEqual(self.item(longer, "Fischsuppe")["recipe"]["tastes"][0]["name"], "Alex")
        self.assertNotIn("suits_all", self.codes(self.item(longer, "Fischsuppe")))

    # ----- another one, and a wish -----

    def test_the_same_seed_gives_the_same_week_and_another_seed_another(self):
        self.recipes(*"ABCDEFGHIJKL")
        first = self.titles(self.propose(seed=3))
        self.assertEqual(self.titles(self.propose(seed=3)), first)
        self.assertTrue(any(self.titles(self.propose(seed=seed)) != first for seed in range(4, 10)))

    def test_another_one_for_a_day_keeps_the_others(self):
        self.recipes(*"ABCDEFGH")
        first = self.propose(TODAY, "2026-11-27")
        rejected = first["items"][1]
        keep = [
            {"day": item["day"], "slot_id": item["slot_id"], "recipe_id": item["recipe"]["id"]}
            for item in first["items"]
            if item is not rejected
        ]
        second = self.propose(TODAY, "2026-11-27", seed=1, keep=keep, skip=[rejected["recipe"]["id"]])
        self.assertEqual(
            [self.titles(second)[index] for index in (0, 2, 3)], [self.titles(first)[index] for index in (0, 2, 3)]
        )
        self.assertEqual([item["kept"] for item in second["items"]], [True, False, True, True])
        self.assertNotIn(self.titles(second)[1], self.titles(first))
        # What is kept for a meal taken in the meantime is dropped
        self.plan(TODAY, first["items"][3]["recipe"]["id"])
        third = self.propose(TODAY, "2026-11-27", keep=keep)
        self.assertEqual([item["day"] for item in third["items"]][0], TOMORROW)

    def test_a_wish_puts_recipes_forward_and_leaves_others_out(self):
        ids = self.recipes("Salat", "Suppe", "Braten", "A")
        for seed in range(5):
            proposal = self.propose(TODAY, TOMORROW, seed=seed, prefer=[ids["Salat"], ids["Suppe"]], avoid=[ids["A"]])
            self.assertEqual(sorted(self.titles(proposal)), ["Salat", "Suppe"])
            self.assertEqual(self.codes(proposal["items"][0])[0], "wished")
        four = self.propose(TODAY, "2026-11-27", prefer=[ids["Salat"]], avoid=[ids["A"]])
        self.assertEqual(sorted(self.titles(four)), ["Braten", "Salat", "Suppe"])

    # ----- repeat a week -----

    def test_a_week_is_repeated_on_its_weekdays_where_the_meal_is_free(self):
        ids = self.recipes("Montag", "Mittwoch", "Freitag", "Anderes")
        self.env.today = date(2026, 11, 16)
        self.plan("2026-11-16", ids["Montag"])
        self.plan("2026-11-18", ids["Mittwoch"], self.lunch["id"])
        self.plan("2026-11-20", ids["Freitag"])
        self.alex.post(
            f"{self.base}/plan/entries",
            json={"day": "2026-11-19", "kind": "note", "note": "Essen gehen", "slot_id": self.dinner["id"]},
        )
        self.env.today = date(2026, 11, 24)
        self.plan("2026-11-27", ids["Anderes"])

        def repeat(start: str, end: str) -> dict:
            body = {"source": "2026-11-19", "start": start, "end": end}
            response = self.alex.post(f"{self.base}/plan/proposal/repeat", json=body)
            self.assertEqual(response.status_code, 200, response.text)
            return response.json()

        # This week: Monday is over, Friday's dinner is taken
        this_week = repeat(MONDAY, SUNDAY)
        self.assertEqual(
            [(item["day"], item["slot_id"], item["recipe"]["title"]) for item in this_week["items"]],
            [(TOMORROW, self.lunch["id"], "Mittwoch")],
        )
        self.assertEqual(self.codes(this_week["items"][0]), ["repeated"])
        next_week = repeat(NEXT_MONDAY, "2026-12-06")
        self.assertEqual(
            [(item["day"], item["recipe"]["title"]) for item in next_week["items"]],
            [("2026-11-30", "Montag"), ("2026-12-02", "Mittwoch"), ("2026-12-04", "Freitag")],
        )


class FakeWishMessages:
    """Stands where client.messages is: remembers the request and answers what the test set."""

    def __init__(self, answer: AiWish | None = None, stop_reason: str = "end_turn"):
        self.answer, self.stop_reason, self.requests = answer, stop_reason, []

    def parse(self, **request):
        self.requests.append(request)
        return SimpleNamespace(
            parsed_output=None if self.stop_reason in ("refusal", "max_tokens") else self.answer,
            stop_reason=self.stop_reason,
            usage=SimpleNamespace(input_tokens=2100, output_tokens=300),
        )


class WishTests(GroupSetupMixin, unittest.TestCase):
    def setUp(self):
        super().setUp()
        env_key = mock.patch.dict("os.environ", {"ANTHROPIC_API_KEY": "sk-ant-test"})
        env_key.start()
        self.addCleanup(env_key.stop)

    def model(self, **options) -> FakeWishMessages:
        messages = FakeWishMessages(**options)
        patcher = mock.patch.object(recipe_ai, "_client", return_value=SimpleNamespace(messages=messages))
        patcher.start()
        self.addCleanup(patcher.stop)
        return messages

    def recipe(self, title: str, lines: tuple[str, ...] = (), **fields) -> int:
        body = {"title": title, "servings": 4, "ingredients": [{"text": line} for line in lines], "steps": [], **fields}
        return self.alex.post(f"{self.base}/recipes", json=body).json()["id"]

    def wish(self, text: str = "leicht und schnell", client=None):
        return (client or self.alex).post(f"{self.base}/plan/proposal/wish", json={"text": text})

    def usage(self) -> list[AiUsage]:
        with self.env.SessionLocal() as db:
            return list(db.query(AiUsage).order_by(AiUsage.id))

    def test_a_wish_names_recipes_to_prefer_and_to_avoid(self):
        salad = self.recipe("Salat", ("1 Gurke", "200 g Feta"), tags=["leicht"], prep_minutes=15)
        roast = self.recipe("Schweinsbraten", ("1 kg Schweinefleisch",), cook_minutes=150)
        soup = self.recipe("Suppe")
        self.alex.put(f"{self.base}/recipes/{salad}/rating", json={"stars": 4})
        self.alex.post(f"{self.base}/recipes/{roast}/cooked", json={})
        messages = self.model(
            answer=AiWish(prefer=[salad, soup, salad, 99999], avoid=[roast, soup], note="  Leichtes vorgezogen.</br> ")
        )
        answer = self.wish("  leicht und   schnell ")
        self.assertEqual(answer.status_code, 200, answer.text)
        # Only this household's recipes, each once, and what is asked for is not left out
        self.assertEqual(answer.json(), {"prefer": [salad, soup], "avoid": [roast], "note": "Leichtes vorgezogen."})

        request = messages.requests[0]
        self.assertEqual(request["model"], "claude-sonnet-5-5")
        self.assertIs(request["output_format"], AiWish)
        self.assertIn("prefer", request["system"])
        text = request["messages"][0]["content"][0]["text"]
        self.assertTrue(text.startswith("Wish: leicht und schnell\n"))
        # The note comes in the language of the household, whatever language the wish is in
        language = {"de": "German", "en": "English"}[self.alex.get(self.base).json()["language"]]
        self.assertIn(f"\nLanguage of the note: {language}\n", text)
        rows = {row["id"]: row for row in map(json.loads, text.split("per line:\n")[1].splitlines())}
        self.assertEqual(
            rows[salad],
            {
                "id": salad,
                "title": "Salat",
                "tags": ["leicht"],
                "ingredients": ["Gurke", "Feta"],
                "minutes": 15,
                "meals": [],
                "rating": 4.0,
                "days_since_cooked": None,
            },
        )
        self.assertEqual((rows[roast]["minutes"], rows[roast]["days_since_cooked"]), (150, 0))
        # No names of people, no amounts
        self.assertNotIn("Alex", text)
        self.assertNotIn("200 g", text)

        (used,) = self.usage()
        self.assertEqual(
            (used.kind, used.model, used.text_chars, used.input_tokens, used.output_tokens, used.recipes),
            ("wish", "claude-sonnet-5-5", 18, 2100, 300, 3),
        )

    def test_the_wish_goes_into_the_proposal(self):
        salad, roast, soup = self.recipe("Salat"), self.recipe("Braten"), self.recipe("Suppe")
        self.model(answer=AiWish(prefer=[salad], avoid=[roast], note=None))
        hints = self.wish().json()
        slots = self.alex.get(f"{self.base}/meal-slots").json()
        dinner = [slot for slot in slots if slot["kind"] == "main"][-1]
        body = {"start": "2026-11-24", "end": "2026-11-26", "slot_ids": [dinner["id"]]}
        proposal = self.alex.post(
            f"{self.base}/plan/proposal", json={**body, "prefer": hints["prefer"], "avoid": hints["avoid"]}
        ).json()
        self.assertEqual([item["recipe"]["id"] for item in proposal["items"]], [salad, soup])
        self.assertEqual(proposal["items"][0]["reasons"][0]["code"], "wished")
        self.assertEqual(len(proposal["open"]), 1)

    def test_without_recipes_the_model_is_not_asked(self):
        messages = self.model(answer=AiWish(prefer=[], avoid=[], note=None))
        self.assertEqual(self.wish().json(), {"prefer": [], "avoid": [], "note": None})
        self.assertEqual((messages.requests, self.usage()), ([], []))

    def test_what_the_model_does_not_answer_is_named(self):
        self.recipe("Salat")
        self.model(stop_reason="refusal")
        self.assertEqual(self.wish().json()["detail"]["code"], "ai_refused")
        self.model(stop_reason="max_tokens")
        self.assertEqual(self.wish().json()["detail"]["code"], "ai_too_much")
        # Asked is asked: both count
        self.assertEqual([used.kind for used in self.usage()], ["wish", "wish"])
        for text in ("", "   ", "x" * 501):
            self.assertEqual(self.wish(text).status_code, 422)

    def test_without_a_key_there_are_no_wishes_and_they_count_towards_the_limit(self):
        self.recipe("Salat")
        with mock.patch.dict("os.environ", {"ANTHROPIC_API_KEY": ""}):
            self.assertEqual(self.wish().json()["detail"]["code"], "ai_off")
        self.model(answer=AiWish(prefer=[], avoid=[], note=None))
        with mock.patch.dict("os.environ", {"AI_IMPORTS_PER_DAY": "1"}):
            self.assertEqual(self.wish().status_code, 200)
            refused = self.wish(client=self.sam)
            self.assertEqual((refused.status_code, refused.json()["detail"]["code"]), (429, "ai_limit"))

    def test_the_demo_takes_no_wishes(self):
        with mock.patch.dict("os.environ", {"DEMO_MODE": "on"}):
            self.assertEqual(self.wish().json()["detail"]["code"], "demo_not_allowed")
