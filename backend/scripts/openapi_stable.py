"""Write the stable part of the OpenAPI document (app/api/contract.py) to stdout.

    python scripts/openapi_stable.py > tests/fixtures/openapi-<release>.json

A baseline is written once, for a release that adds something to the promise (tests/test_api_contract.py),
under a new name; openapi-1.1.json and openapi-1.9.json stay as they are for the whole of 1.x.
"""

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.api.contract import stable_schema  # noqa: E402
from app.main import app  # noqa: E402

if __name__ == "__main__":
    print(json.dumps(stable_schema(app.openapi()), indent=2, ensure_ascii=False, sort_keys=True))
