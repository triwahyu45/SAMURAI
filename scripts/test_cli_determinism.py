"""Verify render_samurai_cli.py determinism across two separate CLI runs on SwiftShader."""
import subprocess
import sys
import tempfile
from pathlib import Path
from PIL import Image
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
CLI = ROOT / "scripts" / "render_samurai_cli.py"
SPEC = ROOT / "schema" / "examples" / "valid_canvas2d.json"


def run_test():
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
                "--spec", str(SPEC),
                "--workers", "1",
                "--gl-backend", "swiftshader",
                "--ranges", ranges,
                "--frames-only",
                "--frames-dir", str(d),
                "--out", str(o),
            ]
            subprocess.run(cmd, check=True, capture_output=True, text=True)

        for f in frames:
            p1, p2 = d1 / f"frame_{f:05d}.jpg", d2 / f"frame_{f:05d}.jpg"
            b1, b2 = p1.read_bytes(), p2.read_bytes()
            assert b1 == b2, f"Byte mismatch on frame {f}"
            a1 = np.asarray(Image.open(p1).convert("RGB"), dtype=np.int16)
            a2 = np.asarray(Image.open(p2).convert("RGB"), dtype=np.int16)
            assert int(np.abs(a1 - a2).max()) == 0
        print(f"PASS test_cli_determinism: frames={frames}, bytes_identical=True, max_abs_diff=0")


if __name__ == "__main__":
    run_test()
