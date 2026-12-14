"""Output encoding follows the output file's extension unless a format is given (issue #4).

The model is faked to return JPEG bytes, so a PNG on disk proves the scripts
re-encoded by extension instead of passing the response bytes through.
"""

import io
import sys
from types import SimpleNamespace

import pytest
from PIL import Image

from conftest import HAVE_SDK

pytestmark = pytest.mark.skipif(not HAVE_SDK, reason="google-genai not installed")

from google.genai import types  # noqa: E402

import compose_images  # noqa: E402
import edit_image  # noqa: E402
import gemini_images  # noqa: E402
import generate_image  # noqa: E402
import multi_turn_chat  # noqa: E402
from models import resolve_output_format  # noqa: E402
from regenerate import parse_sidecar  # noqa: E402


def _jpeg_part() -> types.Part:
    buf = io.BytesIO()
    Image.new("RGB", (8, 8), (10, 20, 30)).save(buf, format="JPEG")
    return types.Part(inline_data=types.Blob(data=buf.getvalue(), mime_type="image/jpeg"))


def _encoding(path) -> str:
    with Image.open(path) as img:
        return img.format


@pytest.fixture
def fake_client(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    response = SimpleNamespace(parts=[_jpeg_part()])
    client = SimpleNamespace(
        models=SimpleNamespace(generate_content=lambda **_: response),
        chats=SimpleNamespace(create=lambda **_: SimpleNamespace()),
    )
    for module in (generate_image, edit_image, compose_images, gemini_images, multi_turn_chat):
        monkeypatch.setattr(module.genai, "Client", lambda **_: client)
    return client


@pytest.fixture
def ref(tmp_path):
    path = tmp_path / "ref.png"
    Image.new("RGB", (8, 8), (200, 0, 0)).save(path, format="PNG")
    return str(path)


class TestResolveOutputFormat:
    @pytest.mark.parametrize(
        "path, expected",
        [
            ("out.png", "png"),
            ("out.PNG", "png"),
            ("out.jpg", "jpg"),
            ("out.JPEG", "jpg"),
            ("out.webp", "webp"),
            ("out.img", "jpg"),
            ("out", "jpg"),
        ],
    )
    def test_format_from_extension(self, path, expected):
        assert resolve_output_format(path, None) == expected

    def test_explicit_format_wins_over_extension(self):
        assert resolve_output_format("out.png", "jpg") == "jpg"
        assert resolve_output_format("out.jpg", "webp") == "webp"


def _run(script, out, ref, **kwargs):
    if script == "generate":
        generate_image.generate_image("a lighthouse", str(out), **kwargs)
    elif script == "edit":
        edit_image.edit_image(ref, "add clouds", str(out), **kwargs)
    else:
        compose_images.compose_images("combine", str(out), [ref], **kwargs)


@pytest.mark.parametrize("script", ["generate", "edit", "compose"])
class TestScriptsEncodeByExtension:
    @pytest.mark.parametrize(
        "name, encoding, recorded",
        [("out.png", "PNG", "png"), ("out.jpeg", "JPEG", "jpg"), ("out.webp", "WEBP", "webp")],
    )
    def test_no_format_follows_extension(
        self, fake_client, tmp_path, ref, script, name, encoding, recorded
    ):
        out = tmp_path / name
        _run(script, out, ref)
        assert _encoding(out) == encoding
        assert parse_sidecar(out.with_suffix(".prompt"))["format"] == recorded

    def test_unknown_extension_falls_back_to_jpeg(self, fake_client, tmp_path, ref, script):
        out = tmp_path / "out.img"
        _run(script, out, ref)
        assert _encoding(out) == "JPEG"
        assert parse_sidecar(out.with_suffix(".prompt"))["format"] == "jpg"

    def test_explicit_format_wins(self, fake_client, tmp_path, ref, script):
        out = tmp_path / "out.png"
        _run(script, out, ref, output_format="jpg")
        assert _encoding(out) == "JPEG"
        assert parse_sidecar(out.with_suffix(".prompt"))["format"] == "jpg"

    def test_png_path_allows_transparent_without_format(self, fake_client, tmp_path, ref, script):
        out = tmp_path / "out.png"
        _run(script, out, ref, transparent=True)
        assert _encoding(out) == "PNG"


def test_cli_without_format_writes_png(fake_client, tmp_path, monkeypatch):
    out = tmp_path / "lighthouse.png"
    monkeypatch.setattr(sys, "argv", ["generate_image.py", "A watercolor lighthouse", str(out)])
    generate_image.main()
    assert _encoding(out) == "PNG"
    assert parse_sidecar(out.with_suffix(".prompt"))["format"] == "png"


class TestLibraryEncodesByExtension:
    def test_generate(self, fake_client, tmp_path):
        out = tmp_path / "out.png"
        gemini_images.GeminiImageGenerator().generate("a lighthouse", out)
        assert _encoding(out) == "PNG"
        assert parse_sidecar(out.with_suffix(".prompt"))["format"] == "png"

    def test_edit(self, fake_client, tmp_path, ref):
        out = tmp_path / "out.webp"
        gemini_images.GeminiImageGenerator().edit(ref, "add clouds", out)
        assert _encoding(out) == "WEBP"

    def test_compose(self, fake_client, tmp_path, ref):
        out = tmp_path / "out.png"
        gemini_images.GeminiImageGenerator().compose("combine", [ref], out)
        assert _encoding(out) == "PNG"


class TestChatSaveEncodesByExtension:
    @pytest.mark.parametrize(
        "name, encoding", [("shot.png", "PNG"), ("shot.webp", "WEBP"), ("shot.jpg", "JPEG")]
    )
    def test_named_save(self, fake_client, tmp_path, name, encoding):
        chat = multi_turn_chat.ImageChat(output_dir=str(tmp_path))
        chat.current_image = _jpeg_part().as_image()
        path = chat.save_image(name)
        assert _encoding(path) == encoding

    def test_default_name_is_png(self, fake_client, tmp_path):
        chat = multi_turn_chat.ImageChat(output_dir=str(tmp_path))
        chat.current_image = _jpeg_part().as_image()
        path = chat.save_image()
        assert path.endswith(".png")
        assert _encoding(path) == "PNG"

    def test_rgba_image_saves_as_jpeg(self, fake_client, tmp_path):
        chat = multi_turn_chat.ImageChat(output_dir=str(tmp_path))
        chat.current_image = Image.new("RGBA", (8, 8), (0, 0, 0, 0))
        assert _encoding(chat.save_image("shot.jpg")) == "JPEG"
