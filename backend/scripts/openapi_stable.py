"""Write the stable part of the OpenAPI document (app/api/contract.py) to stdout.

    python scripts/openapi_stable.py > tests/fixtures/openapi-1.1.json

The baseline tests/fixtures/openapi-1.1.json may be rewritten until 1.1.0, the first release, is published; from then
on it stays as it is for the whole of 1.x (tests/test_api_contract.py).
"""

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.api.contract import stable_schema  # noqa: E402
from app.main import app  # noqa: E402

if __name__ == "__main__":
    print(json.dumps(stable_schema(app.openapi()), indent=2, ensure_ascii=False, sort_keys=True))
