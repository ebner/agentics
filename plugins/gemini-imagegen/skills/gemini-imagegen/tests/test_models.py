"""Tests for models.py: default sizes, choices contract, thought filtering."""

from types import SimpleNamespace

import pytest

from models import (
    build_generate_config,
    DEFAULT_MODEL,
    LEGACY_MODELS,
    NANO_BANANA_21,
    NANO_BANANA_3,
    PRO_MODEL,
    RASTER_MODEL_CHOICES,
    background_for,
    default_size_for_model,
    extract_outputs,
    extract_text_and_image,
    nearest_aspect_ratio,
    uses_white_key,
    validate_request,
)


# ---------------------------------------------------------------------------
# default_size_for_model
# ---------------------------------------------------------------------------

class TestDefaultSizeForModel:
    def test_pro_without_size_defaults_to_2k(self):
        assert default_size_for_model(PRO_MODEL, None) == "2K"

    def test_pro_preview_without_size_defaults_to_2k(self):
        assert default_size_for_model("gemini-3-pro-image-preview", None) == "2K"

    def test_nano_banana_without_size_stays_none(self):
        assert default_size_for_model(NANO_BANANA_3, None) is None
        assert default_size_for_model(NANO_BANANA_21, None) is None

    def test_legacy_flash_without_size_stays_none(self):
        assert default_size_for_model("gemini-2.5-flash-image", None) is None
        assert default_size_for_model("gemini-3.1-flash-image-preview", None) is None
        assert default_size_for_model("gemini-3.1-flash-image", None) is None

    def test_explicit_size_wins_on_pro(self):
        assert default_size_for_model(PRO_MODEL, "1K") == "1K"

    def test_explicit_size_wins_on_nano_banana(self):
        assert default_size_for_model(NANO_BANANA_3, "8K") == "8K"


# ---------------------------------------------------------------------------
# Model ID contract
# ---------------------------------------------------------------------------

class TestModelChoicesContract:
    def test_ga_ids_are_canonical(self):
        # Pins the sidecar/docs contract: GA IDs, Nano Banana 3 is the default
        assert NANO_BANANA_3 == "gemini-nano-banana-3"
        assert NANO_BANANA_21 == "gemini-nano-banana-2.1"
        assert PRO_MODEL == "gemini-3-pro-image"
        assert DEFAULT_MODEL == NANO_BANANA_3

    def test_choices_accept_ga_and_all_legacy_ids(self):
        # Old .prompt sidecars must keep regenerating via the CLI
        assert NANO_BANANA_3 in RASTER_MODEL_CHOICES
        assert PRO_MODEL in RASTER_MODEL_CHOICES
        assert NANO_BANANA_21 in LEGACY_MODELS
        for legacy in (
            "gemini-nano-banana-2.1",
            "gemini-3.1-flash-image",
            "gemini-3.1-flash-image-preview",
            "gemini-3-pro-image-preview",
            "gemini-2.5-flash-image",
        ):
            assert legacy in RASTER_MODEL_CHOICES


# ---------------------------------------------------------------------------
# extract_text_and_image
# ---------------------------------------------------------------------------

def _part(text=None, inline=None, thought=None):
    p = SimpleNamespace(text=text, inline_data=inline, thought=thought)
    if inline is not None:
        p.as_image = lambda inline=inline: inline
    return p


class TestExtractTextAndImage:
    def test_skips_thought_text_and_image_parts(self):
        parts = [
            _part(text="thinking...", thought=True),
            _part(inline=b"thought-img", thought=True),
            _part(text="final caption"),
            _part(inline=b"final-img"),
        ]
        text, image = extract_text_and_image(parts)
        assert text == "final caption"
        assert image == b"final-img"

    def test_thought_part_never_wins_even_when_last(self):
        parts = [
            _part(text="real"),
            _part(inline=b"real-img"),
            _part(text="late thought", thought=True),
            _part(inline=b"late-thought-img", thought=True),
        ]
        text, image = extract_text_and_image(parts)
        assert text == "real"
        assert image == b"real-img"

    def test_last_non_thought_image_wins(self):
        parts = [_part(inline=b"first"), _part(inline=b"second")]
        _, image = extract_text_and_image(parts)
        assert image == b"second"

    def test_parts_without_thought_attribute(self):
        # Older SDK Part objects may lack .thought entirely
        p = SimpleNamespace(text="hello", inline_data=None)
        text, image = extract_text_and_image([p])
        assert text == "hello"
        assert image is None

    def test_no_parts_returns_none_pair(self):
        assert extract_text_and_image([]) == (None, None)


# ---------------------------------------------------------------------------
# Capability gating
# ---------------------------------------------------------------------------

class TestValidateRequest:
    @pytest.mark.parametrize("ratio", ["1:4", "4:1", "1:8", "8:1"])
    def test_extended_ratios_rejected_on_pro(self, ratio):
        with pytest.raises(ValueError, match=ratio):
            validate_request(PRO_MODEL, aspect_ratio=ratio)

    @pytest.mark.parametrize("model", [NANO_BANANA_3, NANO_BANANA_21, "gemini-3.1-flash-image"])
    def test_extended_ratios_accepted_on_flash_family(self, model):
        validate_request(model, aspect_ratio="8:1")  # does not raise
        assert build_generate_config(model, aspect_ratio="8:1").image_config.aspect_ratio == "8:1"

    def test_extended_ratio_rejected_on_legacy_2_5(self):
        with pytest.raises(ValueError):
            validate_request("gemini-2.5-flash-image", aspect_ratio="1:4")

    def test_8k_only_on_nano_banana_3(self):
        validate_request(NANO_BANANA_3, image_size="8K")
        for model in (NANO_BANANA_21, PRO_MODEL, "gemini-3.1-flash-image"):
            with pytest.raises(ValueError, match="8K"):
                validate_request(model, image_size="8K")

    def test_thinking_levels_per_model(self):
        validate_request(NANO_BANANA_3, thinking_level="medium")
        validate_request("gemini-3.1-flash-image", thinking_level="high")
        with pytest.raises(ValueError, match="medium"):
            validate_request("gemini-3.1-flash-image", thinking_level="medium")
        with pytest.raises(ValueError, match="none"):
            validate_request(PRO_MODEL, thinking_level="high")


class TestBackgroundAndWhiteKey:
    def test_nano_banana_3_gets_native_background(self):
        assert background_for(NANO_BANANA_3, transparent=True) == "TRANSPARENT"
        assert background_for(NANO_BANANA_3, transparent=False) == "OPAQUE"

    def test_other_models_get_no_background_field(self):
        assert background_for(NANO_BANANA_21, transparent=True) is None
        assert background_for(PRO_MODEL, transparent=False) is None

    def test_white_key_only_for_non_native_models(self):
        assert uses_white_key(NANO_BANANA_3, transparent=True) is False
        assert uses_white_key(NANO_BANANA_21, transparent=True) is True
        assert uses_white_key(NANO_BANANA_21, transparent=False) is False


class TestNearestAspectRatio:
    def test_full_hd_is_16_9(self):
        assert nearest_aspect_ratio(1920, 1080) == "16:9"

    def test_banner_uses_extended_ratio_on_nano_banana_3(self):
        assert nearest_aspect_ratio(4000, 500, NANO_BANANA_3) == "8:1"

    def test_banner_falls_back_to_base_ratio_on_pro(self):
        assert nearest_aspect_ratio(4000, 500, PRO_MODEL) == "21:9"


# ---------------------------------------------------------------------------
# extract_outputs (multi-image and SVG parts)
# ---------------------------------------------------------------------------

def _blob_part(data, mime, thought=None):
    inline = SimpleNamespace(data=data, mime_type=mime)

    def as_image():
        if mime == "image/svg+xml":
            raise AssertionError("as_image() must not be called on an SVG part")
        return data

    return SimpleNamespace(text=None, inline_data=inline, thought=thought, as_image=as_image)


class TestExtractOutputs:
    def test_collects_every_raster_image_in_order(self):
        parts = [_blob_part(b"layer0", "image/png"), _blob_part(b"layer1", "image/png")]
        _, images, svgs = extract_outputs(parts)
        assert images == [b"layer0", b"layer1"]
        assert svgs == []

    def test_svg_part_is_returned_as_bytes(self):
        parts = [_blob_part(b"<svg/>", "image/svg+xml"), _blob_part(b"preview", "image/png")]
        _, images, svgs = extract_outputs(parts)
        assert svgs == [b"<svg/>"]
        assert images == [b"preview"]

    def test_thought_images_are_skipped(self):
        parts = [_blob_part(b"draft", "image/png", thought=True), _blob_part(b"final", "image/png")]
        _, images, _ = extract_outputs(parts)
        assert images == [b"final"]

    def test_extract_text_and_image_ignores_svg(self):
        parts = [_blob_part(b"preview", "image/png"), _blob_part(b"<svg/>", "image/svg+xml")]
        _, image = extract_text_and_image(parts)
        assert image == b"preview"

    def test_none_parts(self):
        assert extract_outputs(None) == (None, [], [])
