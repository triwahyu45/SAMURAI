"""
Frame-by-Frame Automated Audit: compares every frame 0..N-1 in --ref-dir vs --sam-dir.
Checks background panel regime match + structural thumbnail MAE, flags contiguous mismatch intervals,
and generates side-by-side contact sheets (audit_act1..6.jpg + audit_mismatches.jpg).
"""
import argparse
import json
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw


def classify_corner_rgb(r: float, g: float, b: float) -> str:
    if r < 45 and g < 45 and b < 45:
        return "BLACK"
    if r > 140 and (r - g) > 75 and (r - b) > 75:
        return "RED"
    lum = 0.299 * r + 0.587 * g + 0.114 * b
    if lum >= 225 and max(abs(r - g), abs(g - b), abs(r - b)) < 25:
        return "OFF_WHITE"
    if lum >= 165 and max(abs(r - g), abs(g - b), abs(r - b)) < 25:
        return "LIGHT_GREY"
    return "TRANSITION"


def regime_compatible(ref_reg: str, sam_reg: str) -> bool:
    if ref_reg == sam_reg:
        return True
    if {ref_reg, sam_reg} <= {"OFF_WHITE", "LIGHT_GREY"}:
        return True
    return False


def get_corner_regime_and_arr(path: Path):
    img = Image.open(path).convert("RGB").resize((160, 90), Image.Resampling.BILINEAR)
    arr = np.asarray(img, dtype=np.float32)
    border = np.concatenate([
        arr[:4, :, :].reshape(-1, 3),
        arr[-4:, :, :].reshape(-1, 3),
        arr[:, :6, :].reshape(-1, 3),
        arr[:, -6:, :].reshape(-1, 3),
    ], axis=0)
    med = np.median(border, axis=0)
    return classify_corner_rgb(float(med[0]), float(med[1]), float(med[2])), arr


def build_pair_sheet(ref_dir: Path, sam_dir: Path, frame_indices: list[int], out_path: Path, fps: float):
    valid = [f for f in frame_indices if (ref_dir / f"frame_{f:05d}.jpg").exists() and (sam_dir / f"frame_{f:05d}.jpg").exists()]
    if not valid:
        return
    cols = 4  # each cell is [REF|SAM] side-by-side (320+320 = 640 x 180)
    rows = (len(valid) + cols - 1) // cols
    cw, ch = 640, 200
    sheet = Image.new("RGB", (cols * cw, rows * ch), (12, 12, 12))
    draw = ImageDraw.Draw(sheet)

    for idx, f in enumerate(valid):
        r_img = Image.open(ref_dir / f"frame_{f:05d}.jpg").resize((320, 180), Image.Resampling.BILINEAR)
        s_img = Image.open(sam_dir / f"frame_{f:05d}.jpg").resize((320, 180), Image.Resampling.BILINEAR)
        c = idx % cols
        r = idx // cols
        x, y = c * cw, r * ch
        sheet.paste(r_img, (x, y + 20))
        sheet.paste(s_img, (x + 320, y + 20))
        draw.rectangle([x, y, x + cw, y + 20], fill=(25, 25, 30))
        draw.line([x + 320, y, x + 320, y + ch], fill=(255, 255, 255), width=2)
        draw.text((x + 6, y + 4), f"REF f={f} ({f / fps:.2f}s)", fill=(255, 210, 100))
        draw.text((x + 326, y + 4), f"SAM f={f}", fill=(120, 255, 180))

    sheet.save(out_path, quality=88)
    print(f"Saved audit sheet: {out_path} ({len(valid)} pairs)")


def main():
    ap = argparse.ArgumentParser(description="Frame-by-frame panel regime and MAE auditor (REF vs SAM)")
    ap.add_argument("--ref-dir", default="ref_frames_all", help="Directory containing reference frame_XXXXX.jpg files")
    ap.add_argument("--sam-dir", default="frames_samurai", help="Directory containing rendered frame_XXXXX.jpg files")
    ap.add_argument("--out-dir", default="comparison", help="Output directory for contact sheets")
    ap.add_argument("--report", default=None, help="Output JSON report path (default: <out-dir>/audit_report.json)")
    ap.add_argument("--total", type=int, default=None, help="Total frames to audit (default: auto-detected from --ref-dir)")
    ap.add_argument("--fps", type=float, default=30.0, help="Frames per second for timestamp labels")
    args = ap.parse_args()

    ref_dir = Path(args.ref_dir)
    sam_dir = Path(args.sam_dir)
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    report_path = Path(args.report) if args.report else (out_dir / "audit_report.json")
    report_path.parent.mkdir(parents=True, exist_ok=True)

    if args.total is not None:
        total_frames = args.total
    else:
        ref_files = sorted(ref_dir.glob("frame_*.jpg"))
        total_frames = len(ref_files)

    fps = args.fps
    non_trans_total = 0
    non_trans_match = 0
    mismatches = []
    mae_list = []

    for f in range(total_frames):
        ref_p = ref_dir / f"frame_{f:05d}.jpg"
        sam_p = sam_dir / f"frame_{f:05d}.jpg"
        if not ref_p.exists() or not sam_p.exists():
            mismatches.append({"f": f, "reason": "missing_frame"})
            continue

        ref_reg, ref_arr = get_corner_regime_and_arr(ref_p)
        sam_reg, sam_arr = get_corner_regime_and_arr(sam_p)
        mae = float(np.abs(ref_arr - sam_arr).mean())
        mae_list.append(mae)

        if ref_reg != "TRANSITION":
            non_trans_total += 1
            if regime_compatible(ref_reg, sam_reg):
                non_trans_match += 1
            else:
                mismatches.append({
                    "f": f,
                    "t": round(f / fps, 2),
                    "ref_reg": ref_reg,
                    "sam_reg": sam_reg,
                    "mae": round(mae, 1),
                })

    intervals = []
    for m in mismatches:
        if not intervals or m["f"] > intervals[-1]["f_end"] + 1:
            intervals.append({
                "f_start": m["f"],
                "f_end": m["f"],
                "ref_reg": m.get("ref_reg", "?"),
                "sam_reg": m.get("sam_reg", "?"),
            })
        else:
            intervals[-1]["f_end"] = m["f"]

    acc = (non_trans_match / max(non_trans_total, 1)) * 100.0
    mean_mae = float(np.mean(mae_list)) if mae_list else 999.0

    report = {
        "total_frames": total_frames,
        "non_transition_frames": non_trans_total,
        "panel_match_count": non_trans_match,
        "panel_accuracy_pct": round(acc, 2),
        "mean_mae": round(mean_mae, 2),
        "mismatch_frame_count": len(mismatches),
        "mismatch_intervals": intervals,
    }
    report_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(f"PANEL ACCURACY: {acc:.2f}% ({non_trans_match}/{non_trans_total}) | Mean MAE: {mean_mae:.2f} | Mismatch intervals: {len(intervals)}")
    for iv in intervals:
        print(f"  Mismatch f={iv['f_start']}..{iv['f_end']} ({iv['f_end'] - iv['f_start'] + 1}f): REF={iv['ref_reg']} vs SAM={iv['sam_reg']}")

    act_span = max(1, (total_frames + 5) // 6) if total_frames < 2160 else 360
    step = max(1, act_span // 24)
    for act_idx in range(6):
        f0 = act_idx * act_span
        f1 = min((act_idx + 1) * act_span, total_frames)
        if f0 >= total_frames:
            break
        sample_frames = list(range(f0, f1, step))
        build_pair_sheet(ref_dir, sam_dir, sample_frames, out_dir / f"audit_act{act_idx + 1}.jpg", fps)

    if intervals:
        rep_frames = [iv["f_start"] for iv in intervals[:24]]
        build_pair_sheet(ref_dir, sam_dir, rep_frames, out_dir / "audit_mismatches.jpg", fps)


if __name__ == "__main__":
    main()
