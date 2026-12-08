"""Verify render_samurai_cli.py determinism across two separate CLI runs on SwiftShader (canvas2d + webgl)."""
import json
import subprocess
import sys
import tempfile
from pathlib import Path
from PIL import Image
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
CLI = ROOT / "scripts" / "render_samurai_cli.py"
SPECS = [
    ("canvas2d", ROOT / "schema" / "examples" / "valid_canvas2d.json"),
    ("webgl", ROOT / "schema" / "examples" / "valid_webgl.json"),
]


def verify_spec_determinism(label: str, spec_path: Path):
    with tempfile.TemporaryDirectory() as td:
        scratch = Path(td)
        d1, d2 = scratch / "run1", scratch / "run2"
        o1, o2 = scratch / "out1.mp4", scratch / "out2.mp4"
        for d in (d1, d2):
            d.mkdir(parents=True, exist_ok=True)
        frames = [0, 15, 30]
        ranges = ",".join(str(f) for f in frames)
        for d, o in ((d1, o1), (d2, o2)):
            cmd = [
                sys.executable, str(CLI),
                "--runner", "spec",
                "--spec", str(spec_path),
                "--workers", "1",
                "--gl-backend", "swiftshader",
                "--ranges", ranges,
                "--frames-only",
                "--frames-dir", str(d),
                "--out", str(o),
            ]
            res = subprocess.run(cmd, capture_output=True, text=True)
            if res.returncode != 0:
                raise RuntimeError(f"{label} CLI failed:\nSTDOUT:\n{res.stdout}\nSTDERR:\n{res.stderr}")

        meta = json.loads((d1 / "render_meta.json").read_text(encoding="utf-8"))
        assert meta.get("gl_backend") == "swiftshader", f"Unexpected gl_backend: {meta}"
        assert meta.get("runner") == "spec" and meta.get("renderer") == label, f"Unexpected render_meta: {meta}"

        for f in frames:
            p1, p2 = d1 / f"frame_{f:05d}.jpg", d2 / f"frame_{f:05d}.jpg"
            b1, b2 = p1.read_bytes(), p2.read_bytes()
            assert b1 == b2, f"[{label}] Byte mismatch on frame {f}"
            a1 = np.asarray(Image.open(p1).convert("RGB"), dtype=np.int16)
            a2 = np.asarray(Image.open(p2).convert("RGB"), dtype=np.int16)
            assert int(np.abs(a1 - a2).max()) == 0, f"[{label}] Pixel diff on frame {f}"
            assert a1.std() > 0.5, f"[{label}] Frame {f} appears blank (std={a1.std():.3f})"
        print(f"PASS test_cli_determinism[{label}]: frames={frames}, bytes_identical=True, max_abs_diff=0")


def run_test():
    for label, spec_path in SPECS:
        verify_spec_determinism(label, spec_path)


if __name__ == "__main__":
    run_test()
