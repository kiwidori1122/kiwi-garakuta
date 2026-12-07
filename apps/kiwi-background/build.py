"""Build on GitHub Actions; ship pinned model and dependency notices."""
from pathlib import Path
import hashlib
import importlib.metadata as metadata
import json
import os
import shutil
import subprocess
import sys
import tempfile
import urllib.request
import zipfile

ROOT = Path(__file__).resolve().parent
VERSION = "0.1.0"
NAME = "KiwiBackground"


def prepare_model():
    pin = json.loads((ROOT / "model-pin.json").read_text(encoding="utf-8"))
    target = ROOT / "native/u2netp.onnx"
    target.parent.mkdir(exist_ok=True)
    if not target.exists():
        with urllib.request.urlopen(pin["url"], timeout=120) as response:
            raw = response.read(pin["size"] + 1)
        if len(raw) != pin["size"] or hashlib.sha256(raw).hexdigest() != pin["sha256"]:
            raise ValueError("Model download mismatch")
        target.write_bytes(raw)
    if target.stat().st_size != pin["size"] or hashlib.sha256(target.read_bytes()).hexdigest() != pin["sha256"]:
        raise ValueError("Model pin mismatch")
    return target


def build():
    if os.name != "nt" or sys.version_info[:3] != (3, 13, 2):
        raise SystemExit("Build on Windows x64 with Python 3.13.2")
    if os.environ.get("GITHUB_ACTIONS") != "true":
        raise SystemExit("Distribution builds run only in GitHub Actions")
    prepare_model()
    destination = ROOT / "release"
    if destination.exists():
        raise ValueError("Use a clean build directory")
    destination.mkdir()
    with tempfile.TemporaryDirectory(prefix="kiwi-background-build-") as work:
        work = Path(work)
        spec = work / (NAME + ".spec")
        spec.write_text(f'''from PyInstaller.utils.hooks import collect_all
data, binaries, hidden = collect_all('onnxruntime')
data += [({str(ROOT / 'native/u2netp.onnx')!r}, 'assets'), ({str(ROOT / 'model-pin.json')!r}, '.')]
a=Analysis([{str(ROOT / 'main.py')!r}], pathex=[{str(ROOT)!r}], binaries=binaries, datas=data, hiddenimports=hidden, excludes=['IPython','pytest'], noarchive=False)
pyz=PYZ(a.pure)
gui=EXE(pyz,a.scripts,[],exclude_binaries=True,name={NAME!r},console=False,upx=False)
worker=EXE(pyz,a.scripts,[],exclude_binaries=True,name={NAME + 'Worker'!r},console=True,upx=False)
bundle=COLLECT(gui,worker,a.binaries,a.datas,name={NAME!r},upx=False)
''', encoding="utf-8")
        subprocess.run([sys.executable, "-m", "PyInstaller", "--noconfirm", "--clean", "--distpath", str(work / "dist"),
                        "--workpath", str(work / "build"), str(spec)], check=True)
        shutil.copytree(work / "dist" / NAME, destination, dirs_exist_ok=True)
    for name in ["README.txt", "model-pin.json", "rembg-LICENSE.txt", "U2Net-LICENSE.txt", "requirements-build.txt"]:
        shutil.copy2(ROOT / name, destination / name)
    shutil.copy2(ROOT.parents[1] / "LICENSE", destination / "LICENSE")
    licenses = destination / "licenses"
    licenses.mkdir()
    # Preserve upstream license and third-party notices verbatim, including bundled dependencies.
    for distribution in metadata.distributions():
        for file in distribution.files or []:
            basename = Path(str(file)).name.lower()
            if "license" in basename or "copying" in basename or "notice" in basename:
                source = Path(distribution.locate_file(file))
                if source.is_file():
                    relative = Path(str(file))
                    if relative.is_absolute() or ".." in relative.parts:
                        continue
                    target = licenses / distribution.metadata["Name"] / relative
                    target.parent.mkdir(parents=True, exist_ok=True)
                    shutil.copy2(source, target)
    for label, path in [("Python-LICENSE.txt", Path(sys.base_prefix) / "LICENSE.txt"),
                        ("Tcl-LICENSE.terms", ROOT.parent / "common/tcl-8.6.15-LICENSE.terms"),
                        ("Tk-LICENSE.terms", Path(sys.base_prefix) / "tcl/tk8.6/license.terms"),
                        ("OpenSSL-LICENSE.txt", ROOT.parent / "kiwi-phone-screen/OpenSSL-LICENSE.txt")]:
        shutil.copy2(path, licenses / label)
    notices = ["きうい背景消し 0.1.0", "rembg 2.0.89 U2netp preprocessing/prediction: MIT; adapted source in engine.py.",
               "U2Netp model: U-2-Net (Apache-2.0), ONNX distribution from rembg v0.0.0.",
               "CPU inference uses the separately replaceable ONNX Runtime library (MIT).",
               "Python, Tcl/Tk, Pillow, NumPy, ONNX Runtime and other dependency licenses are in licenses/.",
               "The complete source and build requirements are available in the release tag's source archive."]
    (destination / "THIRD-PARTY-NOTICES.txt").write_text("\n".join(notices) + "\n", encoding="utf-8")
    artifact = ROOT / f"{NAME}-{VERSION}-win11-x64.zip"
    with zipfile.ZipFile(artifact, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        for path in sorted(destination.rglob("*")):
            if path.is_file():
                archive.write(path, path.relative_to(destination).as_posix())
    print("Built", artifact.name, artifact.stat().st_size, hashlib.sha256(artifact.read_bytes()).hexdigest())


if __name__ == "__main__":
    if "--prepare-model" in sys.argv:
        prepare_model()
    else:
        build()
