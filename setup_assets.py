"""Optional asset downloader for the Cinema 3D Iron Man (.glb) model.

J.A.R.V.I.S. ships with a built-in Clearcoat PBR Mark XLII procedural suit and
NASA 2K Blue Marble Earth textures out of the box. Run this script to download
the optional 2.25M-polygon, 28-part Cinema 3D Iron Man .glb model (CC-BY-4.0 by
LLIypuk) into `static/models/mark42.glb`.
"""
from __future__ import annotations

import json
import sys
import urllib.request
from pathlib import Path

MODEL_URL = "https://raw.githubusercontent.com/xxjun9527/jarvis-holographic/HEAD/assets/modules/ironman.glb"
MODEL_LABEL = "Iron Man Cinema 3D (Mark 85).glb"

BASE_DIR = Path(__file__).resolve().parent
MODELS_DIR = BASE_DIR / "static" / "models"
TARGET_GLB = MODELS_DIR / "mark42.glb"
TARGET_META = MODELS_DIR / "mark42.meta.json"


def main() -> None:
    MODELS_DIR.mkdir(parents=True, exist_ok=True)
    if TARGET_GLB.exists() and TARGET_GLB.stat().st_size > 1_000_000:
        mb = TARGET_GLB.stat().st_size / (1024 * 1024)
        print(f"[J.A.R.V.I.S.] Cinema 3D model already present: {TARGET_GLB} ({mb:.2f} MB)")
        return

    print("[J.A.R.V.I.S.] Downloading Cinema 3D Iron Man (.glb, ~65 MB, CC-BY-4.0 by LLIypuk)...")
    req = urllib.request.Request(MODEL_URL, headers={"User-Agent": "JARVIS-Asset-Setup/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=120) as resp:
            total = int(resp.headers.get("Content-Length") or 0)
            chunks: list[bytes] = []
            downloaded = 0
            while True:
                buf = resp.read(256 * 1024)
                if not buf:
                    break
                chunks.append(buf)
                downloaded += len(buf)
                if total > 0:
                    pct = downloaded * 100 / total
                    print(f"\r  Progress: {pct:5.1f}% ({downloaded / 1048576:.1f} / {total / 1048576:.1f} MB)", end="", flush=True)
        print()
        raw = b"".join(chunks)
        if raw[:4] != b"glTF":
            raise ValueError("Downloaded file is not a valid binary glTF 2.0 (.glb) file.")
        TARGET_GLB.write_bytes(raw)
        TARGET_META.write_text(json.dumps({"name": MODEL_LABEL}, ensure_ascii=False), encoding="utf-8")
        print(f"[J.A.R.V.I.S.] Saved successfully to {TARGET_GLB} ({len(raw) / 1048576:.2f} MB)")
    except Exception as exc:
        print(f"\n[ERROR] Download failed: {exc}", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
