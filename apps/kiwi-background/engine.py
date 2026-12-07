"""CPU background removal; preprocessing/prediction adapted from rembg (MIT).

Upstream: rembg 2.0.89, sessions/base.py and sessions/u2netp.py.
The unmodified U2Netp model is separately pinned in model-pin.json.
"""
from __future__ import annotations

import hashlib
import io
import json
import os
from pathlib import Path
import re
import sys
import uuid
import warnings

import numpy as np
from PIL import Image, ImageOps, UnidentifiedImageError

MAX_PIXELS = 20_000_000
MAX_BYTES = 40 * 1024 * 1024
Image.MAX_IMAGE_PIXELS = MAX_PIXELS
EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp", ".bmp"}


class UserError(Exception):
    """Messages contain no filesystem paths or backend diagnostics."""


def root() -> Path:
    return Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parent))


def read_image(path: Path) -> Image.Image:
    try:
        if path.suffix.lower() not in EXTENSIONS or not path.is_file():
            raise UserError("PNG・JPEG・WebP・BMPの画像を選んでください。")
        if path.stat().st_size > MAX_BYTES:
            raise UserError("画像は1枚40 MB以下にしてください。")
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(path) as image:
                if image.width * image.height > MAX_PIXELS:
                    raise UserError("画像は2000万画素以下にしてください。")
                if getattr(image, "n_frames", 1) != 1:
                    raise UserError("アニメーション画像には対応していません。")
                result = ImageOps.exif_transpose(image).convert("RGBA")
                result.info.clear()
                return result
    except UserError:
        raise
    except (OSError, UnidentifiedImageError, Image.DecompressionBombError, Image.DecompressionBombWarning):
        raise UserError("画像を読み取れませんでした。画像の形式やサイズを確認してください。") from None


def create_session():
    import onnxruntime as ort
    pin = json.loads((root() / "model-pin.json").read_text(encoding="utf-8"))
    path = root() / ("assets" if getattr(sys, "frozen", False) else "native") / "u2netp.onnx"
    if not path.is_file() or path.stat().st_size != pin["size"] or hashlib.sha256(path.read_bytes()).hexdigest() != pin["sha256"]:
        raise UserError("モデルを確認できません。ZIPをすべて展開し直してください。")
    options = ort.SessionOptions()
    options.intra_op_num_threads = min(4, max(1, os.cpu_count() or 1))
    options.inter_op_num_threads = 1
    options.log_severity_level = 4
    return ort.InferenceSession(str(path), sess_options=options, providers=["CPUExecutionProvider"])


def mask_for(image: Image.Image, session) -> Image.Image:
    # Same normalization and output scaling as rembg's U2netp session.
    sample = np.asarray(image.convert("RGB").resize((320, 320), Image.Resampling.LANCZOS), dtype=np.float32)
    maximum = float(sample.max())
    sample = sample / maximum if maximum else np.zeros_like(sample)
    sample = (sample - np.array([0.485, 0.456, 0.406], dtype=np.float32)) / np.array([0.229, 0.224, 0.225], dtype=np.float32)
    tensor = np.transpose(sample, (2, 0, 1))[None].astype(np.float32)
    prediction = session.run(None, {session.get_inputs()[0].name: tensor})[0][:, 0, :, :].squeeze()
    if not np.isfinite(prediction).all():
        raise UserError("画像の処理に失敗しました。別の画像で試してください。")
    low, high = float(prediction.min()), float(prediction.max())
    scaled = (prediction - low) / (high - low) if high - low > 1e-8 else np.zeros_like(prediction)
    return Image.fromarray(np.clip(scaled * 255, 0, 255).astype(np.uint8)).resize(image.size, Image.Resampling.LANCZOS)


def compose(image: Image.Image, mask: Image.Image, mode: str, color: str, crisp: bool, crop: bool) -> Image.Image:
    if mode not in {"transparent", "color", "mask"}:
        raise UserError("保存方法を選び直してください。")
    if not re.fullmatch(r"#[0-9A-Fa-f]{6}", color):
        raise UserError("背景色は #FFFFFF のような6桁の色で指定してください。")
    if crisp:
        mask = mask.point(lambda x: 255 if x >= 128 else 0)
    alpha = Image.fromarray(((np.asarray(mask, dtype=np.uint16) * np.asarray(image.getchannel("A"), dtype=np.uint16)) // 255).astype(np.uint8))
    result = image.copy()
    result.putalpha(alpha)
    if crop:
        bounds = alpha.point(lambda x: 255 if x > 8 else 0).getbbox()
        if bounds:
            result = result.crop(bounds)
            alpha = alpha.crop(bounds)
    if mode == "mask":
        return alpha
    if mode == "color":
        background = Image.new("RGBA", result.size, color)
        return Image.alpha_composite(background, result).convert("RGB")
    return result


def save_new(image: Image.Image, source: Path, folder: Path, job: str) -> Path:
    if not folder.is_dir() or not re.fullmatch(r"[0-9a-f]{32}", job):
        raise UserError("保存先のフォルダーを選び直してください。")
    # Finish encoding before publication. Windows rename never replaces existing files.
    temporary = folder / (".kiwi-background-" + job + "-" + uuid.uuid4().hex + ".tmp")
    try:
        data = io.BytesIO()
        image.save(data, format="PNG")
        with temporary.open("xb") as stream:
            stream.write(data.getvalue())
            stream.flush()
            os.fsync(stream.fileno())
        for index in range(1, 10001):
            suffix = "" if index == 1 else f"_{index}"
            target = folder / (source.stem + "_background" + suffix + ".png")
            try:
                if os.name == "nt":
                    os.rename(temporary, target)
                else:
                    os.link(temporary, target)
                    temporary.unlink()
                return target
            except FileExistsError:
                continue
        raise UserError("同じ名前の画像が多すぎます。別の保存先を選んでください。")
    except OSError:
        raise UserError("保存できませんでした。空き容量と保存先の権限を確認してください。") from None
    finally:
        if temporary.exists():
            temporary.unlink(missing_ok=True)


def cleanup_temporary(folder: Path, job: str) -> None:
    if not re.fullmatch(r"[0-9a-f]{32}", job) or not folder.is_dir():
        return
    for path in folder.glob(".kiwi-background-" + job + "-*.tmp"):
        if path.parent.resolve() == folder.resolve() and path.is_file() and not path.is_symlink():
            try:
                path.unlink()
            except OSError:
                pass


def worker() -> int:
    def emit(event):
        print(json.dumps(event, ensure_ascii=True), flush=True)
    try:
        request = json.loads(sys.stdin.readline(256 * 1024))
        files = request["files"]
        folder = Path(request["folder"])
        job = request["job"]
        if not isinstance(files, list) or not 1 <= len(files) <= 100:
            raise UserError("画像は1～100枚で選んでください。")
        if not folder.is_dir() or not re.fullmatch(r"[0-9a-f]{32}", job):
            raise UserError("保存先のフォルダーを選び直してください。")
        emit({"type": "loading"})
        session = create_session()
        for index, filename in enumerate(files):
            try:
                path = Path(filename)
                image = read_image(path)
                mask = mask_for(image, session)
                result = compose(image, mask, request["mode"], request["color"], bool(request["crisp"]), bool(request["crop"]))
                target = save_new(result, path, folder, job)
                emit({"type": "saved", "index": index, "path": str(target), "width": result.width, "height": result.height})
            except UserError as error:
                emit({"type": "failed", "index": index, "message": str(error)})
        emit({"type": "done"})
        return 0
    except UserError as error:
        emit({"type": "error", "message": str(error)})
        return 1
    except Exception:
        emit({"type": "error", "message": "処理を完了できませんでした。ZIPを展開し直してからお試しください。"})
        return 1


if __name__ == "__main__":
    raise SystemExit(worker())
