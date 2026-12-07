"""Test the actual distribution's worker in an extracted ZIP."""
from pathlib import Path
import hashlib
import json
import subprocess
import sys
import tempfile
import uuid
import zipfile
from PIL import Image
from verify import fixture


def smoke(package):
    pin = json.loads(Path(__file__).with_name("model-pin.json").read_text())
    with tempfile.TemporaryDirectory(prefix="kiwi-background-package-") as td:
        root = Path(td)
        with zipfile.ZipFile(package) as archive:
            assert archive.testzip() is None
            required = {"KiwiBackground.exe", "KiwiBackgroundWorker.exe", "README.txt", "LICENSE", "THIRD-PARTY-NOTICES.txt", "rembg-LICENSE.txt", "U2Net-LICENSE.txt"}
            assert required <= set(archive.namelist())
            assert any("onnxruntime" in n.lower() and ("license" in n.lower() or "notice" in n.lower()) for n in archive.namelist())
            assert any("pillow" in n.lower() and "license" in n.lower() for n in archive.namelist())
            archive.extractall(root / "app")
        model = root / "app/_internal/assets/u2netp.onnx"
        assert hashlib.sha256(model.read_bytes()).hexdigest() == pin["sha256"]
        source = root / "mug.png"; fixture(source)
        original = hashlib.sha256(source.read_bytes()).hexdigest()
        output = root / "output"; output.mkdir()
        for mode in ["transparent", "color", "mask"]:
            request = {"files": [str(source)], "folder": str(output), "job": uuid.uuid4().hex, "mode": mode, "color": "#FFFFFF", "crisp": False, "crop": False}
            process = subprocess.run([str(root / "app/KiwiBackgroundWorker.exe"), "--worker"], input=json.dumps(request),
                                     capture_output=True, text=True, encoding="utf-8", timeout=90, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
            assert process.returncode == 0, "Frozen worker failed"
            events = [json.loads(line) for line in process.stdout.splitlines()]
            assert events[-1]["type"] == "done" and not any(e["type"] in {"error", "failed"} for e in events)
            path = Path(next(e["path"] for e in events if e["type"] == "saved"))
            with Image.open(path) as image:
                assert image.size == (800, 600)
                assert image.mode == {"transparent": "RGBA", "color": "RGB", "mask": "L"}[mode]
                if mode == "transparent":
                    assert image.getchannel("A").getextrema()[0] < 20
                    assert image.getchannel("A").getextrema()[1] > 230
        assert len(list(output.glob("*.png"))) == 3
        assert not list(output.glob("*.tmp"))
        assert original == hashlib.sha256(source.read_bytes()).hexdigest()
    print("Actual ZIP: three modes, model digest, alpha, notices and no-overwrite passed.")


if __name__ == "__main__":
    smoke(Path(sys.argv[1]))
