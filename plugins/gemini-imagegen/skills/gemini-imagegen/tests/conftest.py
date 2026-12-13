import sys
import types
from pathlib import Path
from unittest.mock import MagicMock

# Use the real google-genai SDK (pinned in requirements.txt) so request builders
# are validated by its pydantic types; no test calls the API. Without the SDK
# installed, fall back to stubs so the pure-function tests still import.
try:
    from google import genai  # noqa: F401
    from google.genai import types as _real_types  # noqa: F401

    HAVE_SDK = True
except ImportError:
    HAVE_SDK = False
    _google = types.ModuleType("google")
    _google_genai = types.ModuleType("google.genai")
    _google_genai_types = types.ModuleType("google.genai.types")
    for _name in (
        "ImageConfig", "GenerateContentConfig", "ThinkingConfig",
        "Part", "Blob", "ImageMetadata",
    ):
        setattr(_google_genai_types, _name, MagicMock)
    _google_genai.types = _google_genai_types
    _google_genai.Client = MagicMock
    _google.genai = _google_genai
    sys.modules.setdefault("google", _google)
    sys.modules.setdefault("google.genai", _google_genai)
    sys.modules.setdefault("google.genai.types", _google_genai_types)

sys.path.insert(0, str(Path(__file__).parent.parent / "scripts"))
