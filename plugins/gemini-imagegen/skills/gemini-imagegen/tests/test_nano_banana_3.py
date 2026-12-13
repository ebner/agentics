"""Nano Banana 3 request construction and outputs, run against a fake client.

The fake records every generate_content call; responses are real google-genai
Parts, so extraction and saving run the same code path as a live call.
"""

import io
from types import SimpleNamespace

import pytest
from PIL import Image

from conftest import HAVE_SDK

pytestmark = pytest.mark.skipif(not HAVE_SDK, reason="google-genai not installed")

from google.genai import types  # noqa: E402

import compose_images  # noqa: E402
import edit_image  # noqa: E402
import generate_image  # noqa: E402
import nano_banana_3  # noqa: E402
from regenerate import parse_sidecar  # noqa: E402


def _png(size=(8, 8), color=(255, 255, 255, 255), mode="RGBA") -> bytes:
    buf = io.BytesIO()
    Image.new(mode, size, color).save(buf, format="PNG")
    return buf.getvalue()


def _part(data: bytes, mime: str = "image/png") -> types.Part:
    return types.Part(inline_data=types.Blob(data=data, mime_type=mime))


class FakeClient:
    def __init__(self, parts):
        self.calls = []
        parts_ = parts

        def generate_content(**kwargs):
            self.calls.append(kwargs)
            return SimpleNamespace(parts=parts_)

        self.models = SimpleNamespace(generate_content=generate_content)


@pytest.fixture
def fake(monkeypatch):
    """Install a FakeClient in every script; returns a setter for the response parts."""
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    holder = {}

    def install(parts):
        client = FakeClient(parts)
        holder["client"] = client
        for module in (generate_image, edit_image, compose_images, nano_banana_3):
            monkeypatch.setattr(module.genai, "Client", lambda **_: client)
        return client

    return install


def _enum(value):
    return getattr(value, "value", value)


# ---------------------------------------------------------------------------
# generate / edit / compose: background, white key, 8K, thinking
# ---------------------------------------------------------------------------

class TestGenerateImageRequests:
    def test_jpg_on_nano_banana_3_requests_opaque(self, fake, tmp_path):
        client = fake([_part(_png(color=(10, 20, 30, 255)))])
        generate_image.generate_image("a cat", str(tmp_path / "cat.jpg"))
        config = client.calls[0]["config"]
        assert client.calls[0]["model"] == "gemini-nano-banana-3"
        assert _enum(config.image_config.background) == "OPAQUE"

    def test_transparent_png_on_nano_banana_3_is_native(self, fake, tmp_path):
        # An opaque white pixel survives: the white key is not applied on NB3
        client = fake([_part(_png(color=(255, 255, 255, 255)))])
        out = tmp_path / "icon.png"
        generate_image.generate_image("an icon", str(out), output_format="png", transparent=True)
        assert _enum(client.calls[0]["config"].image_config.background) == "TRANSPARENT"
        assert Image.open(out).getpixel((0, 0))[3] == 255

    def test_transparent_png_on_nano_banana_21_uses_white_key(self, fake, tmp_path):
        client = fake([_part(_png(color=(255, 255, 255, 255)))])
        out = tmp_path / "icon.png"
        generate_image.generate_image(
            "an icon", str(out), model="gemini-nano-banana-2.1",
            output_format="png", transparent=True,
        )
        assert client.calls[0]["config"].image_config is None
        assert Image.open(out).getpixel((0, 0))[3] == 0

    def test_8k_on_nano_banana_21_fails_before_any_call(self, fake, tmp_path):
        client = fake([_part(_png())])
        with pytest.raises(ValueError, match="8K"):
            generate_image.generate_image(
                "x", str(tmp_path / "x.jpg"), model="gemini-nano-banana-2.1", image_size="8K"
            )
        assert client.calls == []

    def test_8k_and_thinking_reach_the_request_and_sidecar(self, fake, tmp_path):
        client = fake([_part(_png())])
        out = tmp_path / "wide.jpg"
        generate_image.generate_image(
            "a panorama", str(out), aspect_ratio="8:1", image_size="8K", thinking_level="high"
        )
        config = client.calls[0]["config"]
        assert config.image_config.image_size == "8K"
        assert config.image_config.aspect_ratio == "8:1"
        assert _enum(config.thinking_config.thinking_level) == "HIGH"
        assert parse_sidecar(out.with_suffix(".prompt"))["thinking_level"] == "high"

    def test_compose_sends_background_on_nano_banana_3(self, fake, tmp_path):
        client = fake([_part(_png())])
        ref = tmp_path / "ref.png"
        ref.write_bytes(_png())
        compose_images.compose_images("combine", str(tmp_path / "out.jpg"), [str(ref)])
        assert _enum(client.calls[0]["config"].image_config.background) == "OPAQUE"


class TestHardMaskEdit:
    def _files(self, tmp_path, mask_size=(8, 8), mask_format="PNG"):
        base = tmp_path / "base.png"
        base.write_bytes(_png(size=(8, 8), color=(0, 0, 255, 255)))
        mask = tmp_path / ("mask.png" if mask_format == "PNG" else "mask.jpg")
        Image.new("L", mask_size, 255).save(mask, format=mask_format)
        return base, mask

    def test_mask_edit_tags_base_and_mask_parts(self, fake, tmp_path):
        client = fake([_part(_png())])
        base, mask = self._files(tmp_path)
        out = tmp_path / "edited.png"
        edit_image.edit_image(
            str(base), "make it red", str(out), output_format="png", mask_path=str(mask)
        )
        contents = client.calls[0]["contents"]
        assert _enum(contents[0].image_metadata.reference_type) == "BASE_IMAGE"
        assert _enum(contents[1].image_metadata.reference_type) == "MASK"
        assert contents[1].inline_data.mime_type == "image/png"
        assert contents[2] == "make it red"
        assert parse_sidecar(out.with_suffix(".prompt"))["mask_image"] == str(mask)

    def test_mask_size_mismatch_is_refused(self, fake, tmp_path):
        client = fake([_part(_png())])
        base, mask = self._files(tmp_path, mask_size=(4, 4))
        with pytest.raises(ValueError, match="must match"):
            edit_image.edit_image(str(base), "x", str(tmp_path / "o.png"), mask_path=str(mask))
        assert client.calls == []

    def test_jpeg_mask_is_refused(self, fake, tmp_path):
        fake([_part(_png())])
        base, mask = self._files(tmp_path, mask_format="JPEG")
        with pytest.raises(ValueError, match="PNG"):
            edit_image.edit_image(str(base), "x", str(tmp_path / "o.png"), mask_path=str(mask))

    def test_mask_on_nano_banana_21_is_refused(self, fake, tmp_path):
        fake([_part(_png())])
        base, mask = self._files(tmp_path)
        with pytest.raises(ValueError, match="gemini-nano-banana-3"):
            edit_image.edit_image(
                str(base), "x", str(tmp_path / "o.png"),
                model="gemini-nano-banana-2.1", mask_path=str(mask),
            )


# ---------------------------------------------------------------------------
# nano_banana_3 tasks
# ---------------------------------------------------------------------------

class TestUpscale:
    def test_image_only_request_with_upscale_task(self, fake, tmp_path):
        client = fake([_part(_png(size=(16, 16)))])
        src = tmp_path / "small.png"
        src.write_bytes(_png())
        written = nano_banana_3.upscale_images([str(src)], str(tmp_path / "big.png"), "4K")
        call = client.calls[0]
        assert all(isinstance(c, types.Part) for c in call["contents"])  # no text part
        assert _enum(call["config"].image_config.task) == "UPSCALE"
        assert call["config"].image_config.image_size == "4K"
        assert call["config"].image_config.aspect_ratio is None
        assert [p.name for p in written] == ["big.png"]
        sidecar = parse_sidecar(tmp_path / "big.prompt")
        assert sidecar["type"] == "upscale" and sidecar["input_images"] == [str(src)]

    def test_several_inputs_get_numbered_outputs(self, fake, tmp_path):
        fake([_part(_png()), _part(_png())])
        srcs = []
        for name in ("a.png", "b.png"):
            (tmp_path / name).write_bytes(_png())
            srcs.append(str(tmp_path / name))
        written = nano_banana_3.upscale_images(srcs, str(tmp_path / "up.png"))
        assert [p.name for p in written] == ["up_1.png", "up_2.png"]
        assert all(p.exists() for p in written)

    def test_8k_from_small_input_is_refused(self, fake, tmp_path):
        client = fake([_part(_png())])
        src = tmp_path / "small.png"
        src.write_bytes(_png(size=(1024, 1024)))
        with pytest.raises(ValueError, match="2K first"):
            nano_banana_3.upscale_images([str(src)], str(tmp_path / "o.png"), "8K")
        assert client.calls == []

    def test_8k_from_2k_input_is_allowed(self, tmp_path):
        src = tmp_path / "two_k.png"
        Image.new("RGB", (2048, 2048)).save(src)
        nano_banana_3.check_upscale_input(str(src), "8K")  # does not raise

    def test_wrong_model_is_refused(self, fake, tmp_path):
        fake([_part(_png())])
        src = tmp_path / "s.png"
        src.write_bytes(_png())
        with pytest.raises(ValueError, match="gemini-nano-banana-3"):
            nano_banana_3.upscale_images([str(src)], str(tmp_path / "o.png"), model="gemini-3-pro-image")


class TestLayeredSvg:
    def test_writes_svg_and_preview(self, fake, tmp_path):
        client = fake([_part(b"<svg xmlns='http://www.w3.org/2000/svg'/>", "image/svg+xml"), _part(_png())])
        written = nano_banana_3.generate_layered_svg("a poster", str(tmp_path / "poster.svg"), "3:4")
        assert _enum(client.calls[0]["config"].image_config.task) == "SVG_LAYERING"
        assert [p.name for p in written] == ["poster.svg", "poster_preview.png"]
        assert written[0].read_bytes().startswith(b"<svg")
        sidecar = parse_sidecar(tmp_path / "poster.prompt")
        assert sidecar["type"] == "layered_svg" and sidecar["format"] == "svg"

    def test_missing_svg_part_raises(self, fake, tmp_path):
        fake([_part(_png())])
        with pytest.raises(RuntimeError, match="svg"):
            nano_banana_3.generate_layered_svg("a poster", str(tmp_path / "poster.svg"))


class TestDecompose:
    def test_layers_request_and_outputs(self, fake, tmp_path):
        client = fake([_part(_png()) for _ in range(3)])
        src = tmp_path / "scene.png"
        src.write_bytes(_png(size=(400, 300)))
        prompt = nano_banana_3.decompose_prompt(["the mug", "the plant"])
        written = nano_banana_3.decompose_layers(str(src), str(tmp_path / "scene_layers.png"), prompt)
        config = client.calls[0]["config"]
        assert config.image_config.aspect_ratio == "4:3"
        assert config.image_config.background is None  # AUTO keeps layer 0 opaque
        assert _enum(config.thinking_config.thinking_level) == "HIGH"
        assert [p.name for p in written] == [
            "scene_layers_layer0.png", "scene_layers_layer1.png", "scene_layers_layer2.png",
        ]

    def test_prompt_names_background_and_each_element(self):
        prompt = nano_banana_3.decompose_prompt(["the gate", "the cat", "the title"])
        assert "into 4 separate full-canvas registered layers" in prompt
        assert "(1) the clean, fully inpainted background" in prompt
        assert "(4) the title isolated" in prompt

    @pytest.mark.parametrize("count", [1, 6])
    def test_element_count_outside_2_to_5_is_refused(self, count):
        with pytest.raises(ValueError, match="2 to 5"):
            nano_banana_3.decompose_prompt(["x"] * count)


class TestSegment:
    def test_transparent_background_and_marked_image(self, fake, tmp_path):
        client = fake([_part(_png())])
        src, marked = tmp_path / "shelf.png", tmp_path / "marked.png"
        src.write_bytes(_png())
        marked.write_bytes(_png())
        prompt = nano_banana_3.segment_prompt(["bottle"], marked=True)
        nano_banana_3.segment_objects(str(src), str(tmp_path / "bottle.png"), prompt,
                                      ["bottle"], marked_path=str(marked))
        call = client.calls[0]
        assert _enum(call["config"].image_config.background) == "TRANSPARENT"
        assert len([c for c in call["contents"] if isinstance(c, types.Part)]) == 2
        assert "red markup" in call["contents"][-1]

    def test_prompt_variants(self):
        single = nano_banana_3.segment_prompt(["espresso machine"])
        assert single.startswith("Segment and extract only the espresso machine")
        multi = nano_banana_3.segment_prompt(["chair", "lamp", "plant"], centered=True)
        assert "(1) chair, (2) lamp, and (3) plant" in multi
        assert "Center each object" in multi
        assert "(1) a and (2) b" in nano_banana_3.segment_prompt(["a", "b"])

    def test_marked_with_several_objects_is_refused(self):
        with pytest.raises(ValueError, match="exactly one"):
            nano_banana_3.segment_prompt(["a", "b"], marked=True)


class TestPerceive:
    def test_instances_need_a_target(self):
        with pytest.raises(ValueError, match="--target"):
            nano_banana_3.perception_prompt("instances")

    def test_depth_glass_and_steer(self):
        prompt = nano_banana_3.perception_prompt("depth", glass="surface", steer="Ignore the sky.")
        assert "treat the glass as opaque" in prompt
        assert prompt.endswith("Ignore the sky.")

    def test_request_and_sidecar(self, fake, tmp_path):
        client = fake([_part(_png())])
        src = tmp_path / "room.png"
        src.write_bytes(_png())
        prompt = nano_banana_3.perception_prompt("normals")
        written = nano_banana_3.perceive(str(src), str(tmp_path / "normals.png"), prompt, "normals")
        assert _enum(client.calls[0]["config"].thinking_config.thinking_level) == "HIGH"
        assert written[0].exists()
        sidecar = parse_sidecar(tmp_path / "normals.prompt")
        assert sidecar["type"] == "perception" and sidecar["map"] == "normals"
        assert sidecar["final_prompt"] == prompt


class TestSidecarAndNaming:
    def test_task_sidecar_omits_none_fields(self, tmp_path):
        out = tmp_path / "x.png"
        nano_banana_3.write_task_sidecar(str(out), {"type": "layers", "resolution": None}, "p")
        data = parse_sidecar(tmp_path / "x.prompt")
        assert data["type"] == "layers"
        assert "resolution" not in data
        assert data["final_prompt"] == "p"

    def test_numbered_paths(self):
        assert [p.name for p in nano_banana_3.numbered_paths("o.png", 1)] == ["o.png"]
        assert [p.name for p in nano_banana_3.numbered_paths("o.png", 2)] == ["o_1.png", "o_2.png"]
        assert [p.name for p in nano_banana_3.numbered_paths("o.png", 2, 0, "layer")] == [
            "o_layer0.png", "o_layer1.png",
        ]
