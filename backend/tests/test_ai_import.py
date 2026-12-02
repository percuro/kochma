"""Recipes from photos and texts, read by a model: what is sent, what comes back, what it may cost.

The model is replaced here: a test hands in what it would answer. The real client is used in
the end-to-end tests, against a stand-in for the API (e2e/tests/ai-import.spec.ts).
"""

import base64
import io
import json
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

import anthropic
import httpx2

from app.cli import ai_try
from app.models.ai_usage import AiUsage
from app.services import recipe_ai, safe_fetch, social_text
from app.services.recipe_ai import AiExtraction, AiIngredient, AiRecipe
from tests.kitchen_support import photo
from tests.support import GroupSetupMixin

KEY = {"ANTHROPIC_API_KEY": "sk-test"}


def recipe(**changes) -> AiRecipe:
    fields = {
        "title": "Marillenknödel",
        "description": None,
        "servings": 4,
        "prep_minutes": 30,
        "cook_minutes": None,
        "ingredients": [
            AiIngredient(text="500 g Topfen", section="Für den Teig"),
            AiIngredient(text="150 g Zucker", section=None),
            AiIngredient(text="  ", section=None),
        ],
        "steps": ["Teig kneten.", "", "Knödel 12 Minuten ziehen lassen."],
        "tags": ["Mehlspeise", "#süß", "mehlspeise"],
        "source_name": "Die gute Küche, S. 212",
        "unclear": ["Menge Zucker schwer lesbar: 150 g oder 180 g"],
    }
    return AiRecipe(**{**fields, **changes})


class FakeMessages:
    """Stands where client.messages is: remembers the request and answers what the test set."""

    def __init__(self, recipes=None, stop_reason="end_turn", error=None):
        self.answer = AiExtraction(recipes=[recipe()] if recipes is None else recipes)
        self.stop_reason, self.error, self.requests = stop_reason, error, []

    def parse(self, **request):
        self.requests.append(request)
        if self.error is not None:
            raise self.error
        parsed = None if self.stop_reason in ("refusal", "max_tokens") else self.answer
        return SimpleNamespace(
            parsed_output=parsed,
            stop_reason=self.stop_reason,
            usage=SimpleNamespace(input_tokens=3200, output_tokens=900),
        )


def status_error(kind, code: int, message: str = "refused", body: object = None):
    response = httpx2.Response(code, request=httpx2.Request("POST", "https://api.example/v1/messages"))
    return kind(message, response=response, body=body)


# What the API answered on 02.12.2026 for a key whose account had no credit yet
NO_CREDIT = (
    "Your credit balance is too low to access the Anthropic API. "
    "Please go to Plans & Billing to upgrade or purchase credits."
)


class AiImportTests(GroupSetupMixin, unittest.TestCase):
    def setUp(self):
        super().setUp()
        self.env_key = mock.patch.dict("os.environ", KEY)
        self.env_key.start()
        self.addCleanup(self.env_key.stop)

    def model(self, **options) -> FakeMessages:
        messages = FakeMessages(**options)
        patcher = mock.patch.object(recipe_ai, "_client", return_value=SimpleNamespace(messages=messages))
        patcher.start()
        self.addCleanup(patcher.stop)
        return messages

    def read(self, client=None, **body):
        return (client or self.alex).post(f"{self.base}/recipes/import-ai", json=body)

    def usage(self) -> list[AiUsage]:
        with self.env.SessionLocal() as db:
            return list(db.query(AiUsage).order_by(AiUsage.id))

    def test_a_photo_becomes_a_draft_and_nothing_is_saved(self):
        messages = self.model()
        page = base64.b64encode(photo(3000, 2000, "PNG")).decode()
        answer = self.read(self.sam, images=[page])
        self.assertEqual(answer.status_code, 200, answer.text)
        [draft] = answer.json()["recipes"]
        self.assertEqual((draft["title"], draft["servings"], draft["prep_minutes"]), ("Marillenknödel", 4, 30))
        self.assertEqual(
            draft["ingredients"],
            [{"text": "500 g Topfen", "section": "Für den Teig"}, {"text": "150 g Zucker", "section": None}],
        )
        self.assertEqual(draft["steps"], ["Teig kneten.", "Knödel 12 Minuten ziehen lassen."])
        self.assertEqual(draft["tags"], ["Mehlspeise", "süß"])
        self.assertEqual(draft["source_name"], "Die gute Küche, S. 212")
        self.assertEqual(draft["warnings"], ["Menge Zucker schwer lesbar: 150 g oder 180 g"])
        self.assertEqual(self.alex.get(f"{self.base}/recipes").json(), [])
        # The draft is what the form sends back
        saved = self.sam.post(
            f"{self.base}/recipes", json={k: v for k, v in draft.items() if k not in ("image_url", "warnings")}
        )
        self.assertEqual(saved.status_code, 201, saved.text)

        # What went to the model: the picture made smaller and re-encoded, the model and effort of the instance
        [request] = messages.requests
        self.assertEqual((request["model"], request["output_config"]), ("claude-sonnet-5-5", {"effort": "medium"}))
        self.assertIs(request["output_format"], AiExtraction)
        picture, note = request["messages"][0]["content"]
        self.assertEqual(picture["source"]["media_type"], "image/jpeg")
        sent = base64.b64decode(picture["source"]["data"])
        self.assertTrue(sent.startswith(b"\xff\xd8"))
        self.assertLess(len(sent), 200_000)
        self.assertEqual(note["type"], "text")
        [row] = self.usage()
        self.assertEqual(
            (row.images, row.text_chars, row.input_tokens, row.output_tokens, row.recipes), (1, 0, 3200, 900, 1)
        )

    def test_a_pasted_text_with_its_link(self):
        messages = self.model()
        answer = self.read(text="  Marillenknödel: 500 g Topfen …  ", source_url="https://www.tiktok.com/@a/video/1")
        self.assertEqual(answer.json()["recipes"][0]["source_url"], "https://www.tiktok.com/@a/video/1")
        [content] = messages.requests[0]["messages"][0]["content"]
        self.assertIn("Marillenknödel: 500 g Topfen …", content["text"])
        self.assertEqual(self.usage()[0].text_chars, len("Marillenknödel: 500 g Topfen …"))

    def test_several_recipes_and_none(self):
        self.model(
            recipes=[
                recipe(),
                recipe(title="Zwetschkenknödel"),
                recipe(title="Nur ein Titel", ingredients=[], steps=[]),
            ]
        )
        self.assertEqual(
            [r["title"] for r in self.read(text="x").json()["recipes"]], ["Marillenknödel", "Zwetschkenknödel"]
        )
        self.model(recipes=[])
        none = self.read(text="x")
        self.assertEqual((none.status_code, none.json()["detail"]["code"]), (422, "ai_no_recipe"))
        # Asking costs tokens whether or not a recipe was found
        self.assertEqual([row.recipes for row in self.usage()], [2, 0])

    def test_what_is_not_sent_to_the_model(self):
        messages = self.model()
        cases = [
            ({}, "ai_nothing"),
            ({"text": "   "}, "ai_nothing"),
            ({"images": ["bm90IGFuIGltYWdl"]}, "photo_invalid"),
            ({"images": ["not base64!"]}, "photo_invalid"),
            ({"images": ["x"] * 7}, "ai_nothing"),
            ({"text": "x" * 20_001}, "ai_nothing"),
        ]
        for body, code in cases:
            with self.subTest(body=str(body)[:40]):
                refused = self.read(**body)
                self.assertEqual((refused.status_code, refused.json()["detail"]["code"]), (422, code))
        self.assertEqual((messages.requests, self.usage()), ([], []))

    def test_without_a_key_the_feature_is_off(self):
        self.assertTrue(self.alex.get("/v1/meta").json()["ai_import"])
        with mock.patch.dict("os.environ", {"ANTHROPIC_API_KEY": ""}):
            self.assertFalse(self.alex.get("/v1/meta").json()["ai_import"])
            off = self.read(text="x")
            self.assertEqual((off.status_code, off.json()["detail"]["code"]), (404, "ai_off"))

    def test_the_household_has_a_daily_limit(self):
        self.model()
        with mock.patch.dict("os.environ", {"AI_IMPORTS_PER_DAY": "2"}):
            self.assertEqual(self.read(text="x").status_code, 200)
            self.assertEqual(self.read(self.sam, text="x").status_code, 200)
            third = self.read(text="x")
            self.assertEqual((third.status_code, third.json()["detail"]["code"]), (429, "ai_limit"))
            self.assertEqual(third.json()["detail"]["params"], {"max": 2})
            # Another household has its own
            other = self.alex.post("/v1/groups", json={"name": "Flat"}).json()["id"]
            self.assertEqual(
                self.alex.post(f"/v1/groups/{other}/recipes/import-ai", json={"text": "x"}).status_code, 200
            )
        with mock.patch.dict("os.environ", {"AI_IMPORTS_PER_DAY": "0"}):
            self.assertEqual(self.read(text="x").status_code, 200)

    def test_settings_of_the_instance(self):
        messages = self.model()
        with mock.patch.dict("os.environ", {"AI_MODEL": "claude-haiku-5-5", "AI_EFFORT": "low"}):
            self.read(text="x")
        self.assertEqual(
            (messages.requests[0]["model"], messages.requests[0]["output_config"]),
            ("claude-haiku-5-5", {"effort": "low"}),
        )
        self.assertEqual(self.usage()[0].model, "claude-haiku-5-5")

    def test_ways_the_model_can_fail(self):
        cases = [
            ({"stop_reason": "refusal"}, 422, "ai_refused"),
            ({"stop_reason": "max_tokens"}, 422, "ai_too_much"),
            ({"error": anthropic.APITimeoutError(request=mock.Mock())}, 504, "ai_timeout"),
            ({"error": anthropic.APIConnectionError(request=mock.Mock())}, 502, "ai_unreachable"),
            ({"error": status_error(anthropic.AuthenticationError, 401)}, 502, "ai_key"),
            ({"error": status_error(anthropic.NotFoundError, 404)}, 502, "ai_model"),
            ({"error": status_error(anthropic.RateLimitError, 429)}, 503, "ai_busy"),
            ({"error": status_error(anthropic.BadRequestError, 400)}, 502, "ai_failed"),
            ({"error": status_error(anthropic.BadRequestError, 400, NO_CREDIT)}, 502, "ai_credit"),
            ({"error": status_error(anthropic.APIStatusError, 402)}, 502, "ai_credit"),
            (
                {"error": status_error(anthropic.BadRequestError, 400, body={"error": {"type": "billing_error"}})},
                502,
                "ai_credit",
            ),
            ({"error": status_error(anthropic.InternalServerError, 529)}, 503, "ai_busy"),
        ]
        for options, http, code in cases:
            with self.subTest(code=code):
                self.model(**options)
                failed = self.read(text="x")
                self.assertEqual((failed.status_code, failed.json()["detail"]["code"]), (http, code))
        # Only requests the model answered count
        self.assertEqual(len(self.usage()), 2)


def tiktok_page(desc: str, nickname: str = "Anna") -> bytes:
    import json

    post = {"desc": desc, "author": {"nickname": nickname, "uniqueId": "anna"}}
    data = {"__DEFAULT_SCOPE__": {"webapp.video-detail": {"itemInfo": {"itemStruct": post}}}}
    script = f'<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">{json.dumps(data)}</script>'
    return f"<html><head>{script}</head><body></body></html>".encode()


class SocialTextTests(GroupSetupMixin, unittest.TestCase):
    def fetched(self, body: bytes, url: str = "https://www.tiktok.com/@anna/video/7432950686737845522"):
        return mock.patch.object(safe_fetch, "fetch", return_value=safe_fetch.Fetched(url, "text/html", body, "utf-8"))

    def text(self, url: str):
        return self.sam.post(f"{self.base}/recipes/social-text", json={"url": url})

    def test_which_platform_an_address_is(self):
        cases = {
            "https://www.tiktok.com/@a/video/1": "tiktok",
            "vm.tiktok.com/ZM123/": "tiktok",
            "https://www.instagram.com/reel/Cabc/": "no_text",
            "https://instagram.com/p/Cabc/": "no_text",
            "https://www.chefkoch.de/rezepte/1/x.html": None,
            "https://nottiktok.com/x": None,
            "https://tiktok.com.evil.example/x": None,
        }
        for url, expected in cases.items():
            with self.subTest(url=url):
                self.assertEqual(social_text.platform(url), expected)

    def test_a_tiktok_post_gives_its_caption(self):
        with self.fetched(tiktok_page("Feta-Pasta: 200 g Feta, 500 g Tomaten … #pasta")) as fetch:
            found = self.text("www.tiktok.com/@anna/video/7432950686737845522")
        self.assertEqual(found.status_code, 200, found.text)
        self.assertEqual(fetch.call_args.args[0], "https://www.tiktok.com/@anna/video/7432950686737845522")
        self.assertEqual(
            found.json(),
            {
                "text": "Feta-Pasta: 200 g Feta, 500 g Tomaten … #pasta",
                "source_url": "https://www.tiktok.com/@anna/video/7432950686737845522",
                "source_name": "TikTok: Anna",
            },
        )

    def test_where_there_is_no_text_to_get(self):
        instagram = self.text("https://www.instagram.com/reel/Cabc/")
        self.assertEqual((instagram.status_code, instagram.json()["detail"]["code"]), (422, "social_needs_text"))
        for body in (tiktok_page(""), b"<html>please log in</html>", b""):
            with self.subTest(body=body[:20]), self.fetched(body):
                empty = self.text("https://www.tiktok.com/@a/video/1")
                self.assertEqual((empty.status_code, empty.json()["detail"]["code"]), (422, "social_needs_text"))
        with mock.patch.dict("os.environ", {"URL_IMPORT": "off"}):
            self.assertEqual(self.text("https://www.tiktok.com/@a/video/1").json()["detail"]["code"], "import_off")


class AiTryTests(unittest.TestCase):
    """app.cli.ai_try: the same reading as an import, without a household, for trying a key or a model."""

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.page = Path(folder.name) / "page.png"
        self.page.write_bytes(photo(3000, 2000, "PNG"))

    def run_tool(self, *args: str, env=KEY, **answer) -> tuple[str, FakeMessages]:
        messages = FakeMessages(**answer)
        output = io.StringIO()
        with (
            mock.patch.dict("os.environ", env, clear=False),
            mock.patch("sys.argv", ["ai_try", *args]),
            mock.patch.object(recipe_ai, "_client", return_value=SimpleNamespace(messages=messages)),
            redirect_stdout(output),
        ):
            ai_try.main()
        return output.getvalue(), messages

    def test_without_a_key_it_says_so(self):
        with self.assertRaises(SystemExit) as raised:
            self.run_tool(str(self.page), env={"ANTHROPIC_API_KEY": ""})
        self.assertIn("No key", str(raised.exception))

    def test_a_photo_with_another_model_as_json(self):
        output, messages = self.run_tool("--model", "claude-haiku-5-5", "--effort", "low", "--json", str(self.page))
        result = json.loads(output)
        self.assertEqual((result["model"], result["effort"]), ("claude-haiku-5-5", "low"))
        self.assertEqual((result["input_tokens"], result["output_tokens"]), (3200, 900))
        self.assertEqual(result["drafts"][0]["title"], "Marillenknödel")
        self.assertEqual(result["answer"]["recipes"][0]["unclear"], ["Menge Zucker schwer lesbar: 150 g oder 180 g"])
        # The request is the one an import sends
        [request] = messages.requests
        self.assertEqual((request["model"], request["output_config"]), ("claude-haiku-5-5", {"effort": "low"}))
        self.assertEqual(request["system"], recipe_ai.SYSTEM)
        picture, _ = request["messages"][0]["content"]
        self.assertEqual(picture["source"]["media_type"], "image/jpeg")

    def test_the_report_reads_like_the_form(self):
        output, _ = self.run_tool(str(self.page))
        self.assertIn("# Marillenknödel", output)
        self.assertIn("Für den Teig:\n  - 500 g Topfen", output)
        self.assertIn("! Menge Zucker schwer lesbar", output)
        self.assertIn("3200 tokens in, 900 out", output)

    def test_a_text_from_standard_input(self):
        with mock.patch("sys.stdin", io.StringIO("Marillenknödel: 500 g Topfen …")):
            _, messages = self.run_tool("--text", "-")
        [request] = messages.requests
        self.assertEqual(request["messages"][0]["content"][0]["text"], "Pasted text:\n\nMarillenknödel: 500 g Topfen …")

    def test_a_refusal_is_reported_and_ends_with_an_error(self):
        output = io.StringIO()
        with mock.patch.object(ai_try, "print", create=True, side_effect=lambda text: output.write(text)):
            with self.assertRaises(SystemExit) as raised:
                self.run_tool(str(self.page), stop_reason="refusal")
        self.assertEqual(raised.exception.code, 1)
        self.assertIn("No draft: ai_refused", output.getvalue())
        self.assertIn("stop reason refusal", output.getvalue())

    def test_nothing_to_read(self):
        with self.assertRaises(SystemExit) as raised:
            self.run_tool()
        self.assertIn("ai_nothing", str(raised.exception))


if __name__ == "__main__":
    unittest.main()
