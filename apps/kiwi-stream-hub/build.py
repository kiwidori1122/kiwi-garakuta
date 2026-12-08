"""Build the portable ZIP of the stream hub kit (run by GitHub Actions, not locally)."""
from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

VERSION = "1.0.0"
HERE = Path(__file__).resolve().parent
SRC = HERE / "source"
OUT = HERE / f"KiwiStreamHub-{VERSION}-win-x64.zip"
EXE = HERE / "kiwi_hub_helper.exe"
TOP = "kiwi_stream_hub/"


def run(*cmd: str, **kw) -> str:
    return subprocess.run(cmd, check=True, text=True, capture_output=True, **kw).stdout


def main() -> None:
    env = dict(os.environ, GOOS="windows", GOARCH="amd64", CGO_ENABLED="0")
    subprocess.run(["go", "build", "-trimpath", "-buildvcs=false", "-ldflags", "-H windowsgui -s -w",
                    "-o", str(EXE), "."], cwd=SRC, env=env, check=True)
    data = EXE.read_bytes()
    for marker in (b"runneradmin", b"\\Users\\", b"/home/runner"):
        if marker in data:
            sys.exit(f"build path leaked into the exe: {marker!r}")

    goroot = Path(run("go", "env", "GOROOT").strip())
    notices = (HERE / "THIRD-PARTY-NOTICES.txt").read_text(encoding="utf-8") + "\n" + (goroot / "LICENSE").read_text(encoding="utf-8")

    files = {
        "kiwi_hub_helper.exe": EXE,
        "kiwi_stream_hub.lua": HERE / "kiwi_stream_hub.lua",
        "README.txt": HERE / "README.txt",
        "LICENSE": HERE / "LICENSE",
    }
    for p in sorted((HERE / "kiwi_x_chat").iterdir()):
        files[f"kiwi_x_chat/{p.name}"] = p
    for p in sorted(SRC.iterdir()):
        if p.is_file():
            files[f"source/{p.name}"] = p

    with ZipFile(OUT, "w", ZIP_DEFLATED) as z:
        for name, path in files.items():
            z.write(path, TOP + name)
        z.writestr(TOP + "THIRD-PARTY-NOTICES.txt", notices)
    print(f"built {OUT.name} ({OUT.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
