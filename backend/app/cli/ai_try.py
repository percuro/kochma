"""Try the instance's key and model on a photo or a text, the way an import in the app reads it.

docker compose exec app python -m app.cli.ai_try page.jpg
docker compose exec -T app python -m app.cli.ai_try --text - < caption.txt
python -m app.cli.ai_try --model <model> --effort low --json page1.jpg page2.jpg

Shows what the form would be filled with, what the model was unsure about, and the tokens and
time the request took. Nothing is saved and no household's daily limit is used: the request goes
to Anthropic, is billed to the key, and is not counted in ai_usage.
"""

import argparse
import dataclasses
import json
import sys
import time
from pathlib import Path

from app.config import AI_EFFORTS, ConfigError, get_ai_settings
from app.errors import AppError
from app.services import recipe_ai


def _text(source: str | None) -> str | None:
    if source is None:
        return None
    if source == "-":
        return sys.stdin.read()
    return Path(source).read_text(encoding="utf-8")


def _report(result: dict) -> str:
    lines = [
        f"Model {result['model']}, effort {result['effort']}: {result['seconds']} s, "
        f"{result['input_tokens']} tokens in, {result['output_tokens']} out, stop reason {result['stop_reason']}"
    ]
    if result.get("error"):
        lines.append(f"No draft: {result['error']['code']} ({result['error']['message']})")
    for draft in result.get("drafts", []):
        lines += ["", f"# {draft['title']}"]
        details = [
            f"{label} {draft[key]}"
            for label, key in (("servings", "servings"), ("prep min", "prep_minutes"), ("cook min", "cook_minutes"))
            if draft[key] is not None
        ]
        if draft["source_name"]:
            details.append(f"source: {draft['source_name']}")
        if draft["tags"]:
            details.append("tags: " + ", ".join(draft["tags"]))
        if details:
            lines.append("; ".join(details))
        if draft["description"]:
            lines += ["", draft["description"]]
        lines.append("")
        section = None
        for item in draft["ingredients"]:
            if item["section"] != section and item["section"]:
                lines.append(f"{item['section']}:")
            section = item["section"]
            lines.append(f"  - {item['text']}")
        lines.append("")
        lines += [f"  {number}. {step}" for number, step in enumerate(draft["steps"], 1)]
        if draft["warnings"]:
            lines += ["", "Unclear:"] + [f"  ! {note}" for note in draft["warnings"]]
    return "\n".join(lines)


def main() -> None:
    parser = argparse.ArgumentParser(description="Read a recipe from photos and/or a text with the instance's model")
    parser.add_argument("images", nargs="*", type=Path, help="photos of the recipe (JPEG, PNG, HEIC, WebP)")
    parser.add_argument("--text", metavar="FILE", help="a file with pasted text, or - for standard input")
    parser.add_argument("--model", help="instead of AI_MODEL")
    parser.add_argument("--effort", choices=AI_EFFORTS, help="instead of AI_EFFORT")
    parser.add_argument("--json", action="store_true", help="print the whole answer as JSON")
    args = parser.parse_args()

    try:
        settings = get_ai_settings()
    except ConfigError as exc:
        raise SystemExit(str(exc)) from None
    if settings is None:
        raise SystemExit("No key: set ANTHROPIC_API_KEY (or ANTHROPIC_API_KEY_FILE) first")
    settings = dataclasses.replace(settings, model=args.model or settings.model, effort=args.effort or settings.effort)
    try:
        images = [path.read_bytes() for path in args.images]
        text = _text(args.text)
    except OSError as exc:
        raise SystemExit(str(exc)) from None

    started = time.monotonic()
    try:
        response = recipe_ai.extract(settings, images, text)
    except AppError as error:
        raise SystemExit(f"{error.code}: {error.detail['message']}") from None
    result = {
        "model": settings.model,
        "effort": settings.effort,
        "seconds": round(time.monotonic() - started, 1),
        "stop_reason": response.stop_reason,
        "input_tokens": response.usage.input_tokens,
        "output_tokens": response.usage.output_tokens,
        "answer": response.parsed_output.model_dump() if response.parsed_output is not None else None,
    }
    try:
        result["drafts"] = recipe_ai.drafts(response, None)
    except AppError as error:
        result["error"] = {"code": error.code, "message": error.detail["message"]}

    print(json.dumps(result, ensure_ascii=False, indent=2) if args.json else _report(result))
    if "error" in result:
        sys.exit(1)


if __name__ == "__main__":
    main()
