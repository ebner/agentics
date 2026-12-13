"""Request construction against the real google-genai types (no API calls)."""

import pytest

from conftest import HAVE_SDK

pytestmark = pytest.mark.skipif(not HAVE_SDK, reason="google-genai not installed")

from models import (  # noqa: E402
    NANO_BANANA_21,
    NANO_BANANA_3,
    PRO_MODEL,
    build_generate_config,
    image_part,
)


def _enum_value(value):
    return getattr(value, "value", value)


class TestBuildGenerateConfig:
    def test_nano_banana_3_8k_transparent_high_thinking(self):
        config = build_generate_config(
            NANO_BANANA_3, aspect_ratio="8:1", image_size="8K",
            background="TRANSPARENT", thinking_level="high",
        )
        assert config.image_config.aspect_ratio == "8:1"
        assert config.image_config.image_size == "8K"
        assert _enum_value(config.image_config.background) == "TRANSPARENT"
        assert _enum_value(config.thinking_config.thinking_level) == "HIGH"
        assert config.response_modalities == ["TEXT", "IMAGE"]

    @pytest.mark.parametrize("task", ["UPSCALE", "SVG_LAYERING"])
    def test_task_is_sent_on_nano_banana_3(self, task):
        config = build_generate_config(NANO_BANANA_3, task=task)
        assert _enum_value(config.image_config.task) == task

    @pytest.mark.parametrize("model", [NANO_BANANA_21, PRO_MODEL])
    def test_background_refused_on_other_models(self, model):
        with pytest.raises(ValueError, match="gemini-nano-banana-3"):
            build_generate_config(model, background="OPAQUE")

    def test_task_refused_on_nano_banana_21(self):
        with pytest.raises(ValueError, match="UPSCALE"):
            build_generate_config(NANO_BANANA_21, task="UPSCALE")

    def test_8k_refused_before_any_request_on_pro(self):
        with pytest.raises(ValueError, match="8K"):
            build_generate_config(PRO_MODEL, image_size="8K")

    def test_no_image_config_when_nothing_is_set(self):
        config = build_generate_config(NANO_BANANA_21)
        assert config.image_config is None
        assert config.thinking_config is None

    def test_pro_2k_without_background(self):
        config = build_generate_config(PRO_MODEL, image_size="2K")
        assert config.image_config.image_size == "2K"
        assert config.image_config.background is None

    def test_google_search_tool_is_attached(self):
        config = build_generate_config(NANO_BANANA_3, tools=[{"google_search": {}}])
        assert config.tools and config.tools[0].google_search is not None


class TestImagePart:
    def test_mask_part_carries_reference_type(self):
        part = image_part(b"\x89PNG", "image/png", "MASK")
        assert part.inline_data.mime_type == "image/png"
        assert _enum_value(part.image_metadata.reference_type) == "MASK"

    def test_plain_part_has_no_metadata(self):
        part = image_part(b"\xff\xd8", "image/jpeg")
        assert part.image_metadata is None
