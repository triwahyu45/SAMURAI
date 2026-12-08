"""
Comprehensive contract verification for Samurai Canvas2D & WebGL runners + CLI:
- All 19 canvas2d layer types + --brand-script / window.SamuraiBrandLockups
- All 10 webgl layer types + perspective & ortho2d cameras
- Explicit unknown-type rejection (no silent fallback) in both runners
- Explicit invalid redraw mode rejection in WebGL runner
- Zero dials branching (clean vs kinetic produces max_abs_diff = 0)
- Stateless renderFrame(t) determinism (out-of-order calls produce max_abs_diff = 0)
- Legacy CLI mode (--runner legacy) still works
"""
import copy
import json
import subprocess
import sys
import tempfile
from pathlib import Path
import numpy as np
from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
CLI = ROOT / "scripts" / "render_samurai_cli.py"
VALIDATOR = ROOT / "scripts" / "validate_spec.py"
RUNNER_C2D = ROOT / "engine" / "runner_canvas2d.html"
RUNNER_WGL = ROOT / "engine" / "runner_webgl.html"

GL_ARGS = ["--allow-file-access-from-files", "--enable-webgl", "--use-gl=angle", "--use-angle=swiftshader"]


def build_all_19_canvas2d_spec(register: str = "kinetic") -> dict:
    return {
        "meta": {
            "fps": 30, "width": 1920, "height": 1080, "duration_frames": 60,
            "audio_path": None, "clock_source": "music", "renderer": "canvas2d",
            "shutter_samples": 2, "shutter_angle": 180, "linear_light": True,
        },
        "dials": {
            "clock": "music", "continuity": "cut_on_beat",
            "register": register, "text_policy": "type_as_hero",
        },
        "camera": {
            "type": "ortho2d",
            "position": {"x": [{"t": 0, "v": 0}], "y": [{"t": 0, "v": 0}]},
            "zoom": [{"t": 0, "v": 1.0}, { "t": 2.0, "v": 1.05, "ease": "linear" }],
            "rotZ": [{"t": 0, "v": 0}],
        },
        "scenes": [
            {"id": "s1", "start_frame": 0, "end_frame": 29},
            {"id": "s2", "start_frame": 30, "end_frame": 59},
        ],
        "layers": [
            {"id": "bg1", "type": "panel_bg", "scene_id": "s1", "z": 0,
             "tracks": {"hex": [{"t": 0, "v": "#070709"}, {"t": 0.5, "v": "#0A0A0D"}], "glowHex": [{"t": 0, "v": "#240908"}]},
             "props": {"dotsMode": "dark"}},
            {"id": "bg2", "type": "panel_bg", "scene_id": "s2", "z": 0, "tracks": {},
             "props": {"c1": "#EBE7DF", "c2": "#F5F2EB", "dotsMode": "light"}},
            {"id": "l_embers", "type": "embers", "scene_id": "s1", "z": 1, "tracks": {"alpha": [{"t": 0, "v": 0.45}]},
             "props": {"in_camera": False, "count": 12}},
            {"id": "l_anamo", "type": "anamorphic_flare", "scene_id": "s1", "z": 2, "tracks": {"width": [{"t": 0, "v": 1600}]},
             "props": {"cx": 960, "cy": 540, "color": "#E2261C"}},
            {"id": "l_cflare", "type": "center_flare", "scene_id": "s1", "z": 3, "tracks": {"radius": [{"t": 0, "v": 80}]},
             "props": {"cx": 960, "cy": 540, "rays": 8}},
            {"id": "l_wall", "type": "echo_text_wall", "scene_id": "s1", "z": 4, "tracks": {"offsetY": [{"t": 0, "v": 0}, {"t": 1, "v": 40}]},
             "props": {"text": "TEST", "rows": 3, "alpha": 0.12, "color": "#F4F1EA"}},
            {"id": "l_shapes", "type": "echo_shapes", "scene_id": "s1", "z": 5,
             "transform": {"x": [{"t": 0, "v": 960}], "y": [{"t": 0, "v": 540}], "rotZ": [{"t": 0, "v": 0}, {"t": 1, "v": 18}]},
             "tracks": {"scale": [{"t": 0, "v": 0.9}, {"t": 1, "v": 1.05}]},
             "props": {"shape": "pill", "w": 800, "h": 220, "layers": 3, "fill": "#EA3823", "echoFill": None, "echoStroke": "rgba(226,38,28,0.6)", "echoLineWidth": 4}},
            {"id": "l_star", "type": "echo_shapes", "scene_id": "s1", "z": 6, "tracks": {},
             "props": {"shape": "starburst", "spikes": 12, "outerR": 160, "innerR": 80, "layers": 1, "x": 260, "y": 220, "fill": "#E2261C"}},
            {"id": "l_wide", "type": "wide_text", "scene_id": "s1", "z": 7,
             "transform": {"x": [{"t": 0, "v": 960}], "y": [{"t": 0, "v": 260}]},
             "tracks": {"opacity": [{"t": 0, "v": 1}]}, "props": {"text": "WIDE", "font": "900 120px \"Archivo Black\", sans-serif"}},
            {"id": "l_anim", "type": "animated_text", "scene_id": "s1", "z": 8, "tracks": {},
             "props": {"text": "ANIM", "x": 960, "y": 420, "startF": 0, "dur": 10, "mode": "slideUpMask", "font": "900 110px \"Archivo Black\", sans-serif"}},
            {"id": "l_prop", "type": "proportional_chars", "scene_id": "s1", "z": 9, "tracks": {},
             "props": {"text": "CHARS", "x": 960, "y": 580, "align": "center", "color": "#F4F1EA",
                       "charAnim": {"mode": "anticipateRise", "startF": 0, "stagger": 1, "dur": 8, "riseDist": 60}}},
            {"id": "l_floor", "type": "floor_mask_stagger", "scene_id": "s1", "z": 10, "tracks": {},
             "props": {"text": "FLOOR", "x": 960, "y": 720, "startF": 0, "dur": 8, "font": "900 100px \"Archivo Black\", sans-serif"}},
            {"id": "l_fluid", "type": "fluid_wave_text", "scene_id": "s1", "z": 11, "tracks": {"waveAmp": [{"t": 0, "v": 12}]},
             "props": {"text": "FLUID", "x": 960, "y": 860, "startF": 0, "endF": 29, "font": "900 90px \"Archivo Black\", sans-serif"}},
            {"id": "l_brand", "type": "brand_logo", "scene_id": "s1", "z": 12,
             "transform": {"x": [{"t": 0, "v": 1620}], "y": [{"t": 0, "v": 220}], "scaleX": [{"t": 0, "v": 1.1}]},
             "tracks": {"glow": [{"t": 0, "v": 0.8}]}, "props": {"lockup": "mock_lockup"}},
            {"id": "l_media", "type": "framed_media", "scene_id": "s1", "z": 13, "tracks": {},
             "props": {"x": 80, "y": 760, "w": 240, "h": 140, "bg": "#18181D", "border": "#E2261C"}},
            # Scene 2 covers remaining 6 types cleanly
            {"id": "l_slit", "type": "slit_wave_text", "scene_id": "s2", "z": 1,
             "tracks": {"ampX": [{"t": 1.0, "v": 40}, {"t": 1.8, "v": 0}], "phase": [{"t": 1.0, "v": 0}, {"t": 1.8, "v": 6}]},
             "props": {"text": "SLIT", "x": 960, "y": 240, "color": "#09090B", "font": "900 130px \"Archivo Black\", sans-serif"}},
            {"id": "l_smear", "type": "directional_smear_text", "scene_id": "s2", "z": 2,
             "tracks": {"dxTotal": [{"t": 1.0, "v": -120}, {"t": 1.8, "v": 0}]},
             "props": {"text": "SMEAR", "x": 960, "y": 420, "color": "#E2261C", "font": "900 120px \"Archivo Black\", sans-serif"}},
            {"id": "l_trail", "type": "echo_text_trail", "scene_id": "s2", "z": 3,
             "tracks": {"dxStep": [{"t": 1.0, "v": -26}, {"t": 1.8, "v": 0}]},
             "props": {"text": "TRAIL", "x": 960, "y": 590, "color": "#09090B", "font": "900 120px \"Archivo Black\", sans-serif"}},
            {"id": "l_slice", "type": "diagonal_slice_text", "scene_id": "s2", "z": 4,
             "tracks": {"sliceOffset": [{"t": 1.0, "v": 0}, {"t": 1.8, "v": 36}], "lineWidth": [{"t": 1.0, "v": 6}]},
             "props": {"text": "SLICE", "x": 960, "y": 780, "showLine": True, "color": "#09090B", "font": "900 150px \"Barlow Condensed\", sans-serif"}},
            {"id": "l_ink", "type": "ink_burst", "scene_id": "s2", "z": 5, "tracks": {"rot": [{"t": 1.0, "v": 0}, {"t": 1.8, "v": 0.4}]},
             "props": {"cx": 300, "cy": 540, "outerR": 260, "innerR": 80, "color": "#09090B"}},
            {"id": "l_rad", "type": "radial_burst", "scene_id": "s2", "z": 6, "tracks": {"rot": [{"t": 1.0, "v": 0}, {"t": 1.8, "v": 0.2}]},
             "props": {"cx": 1620, "cy": 540, "lines": 36, "innerR": 60, "outerR": 320, "color": "rgba(9,9,11,0.3)"}},
        ],
        "transitions": [
            {"id": "tr_s1", "type": "whip_pan", "from_scene": "s1", "to_scene": "s1", "at_frame": 0,
             "params": {"scene_id": "s1", "drift_zoom": 0.05, "high_motion_windows": [[26, 34]], "scene_cuts": [0, 30]}},
            {"id": "tr_s2", "type": "whip_pan", "from_scene": "s1", "to_scene": "s2", "at_frame": 30,
             "params": {"scene_id": "s2", "drift_zoom": 0.04, "whip": {"startF": 30, "endF": 59, "inFrames": 4, "inDir": [180, 0]}}},
        ],
        "beats": [],
    }


def build_all_10_webgl_spec(register: str = "kinetic", redraw: str = "static") -> dict:
    return {
        "meta": {
            "fps": 30, "width": 1280, "height": 720, "duration_frames": 60,
            "audio_path": None, "clock_source": "music", "renderer": "webgl",
            "shutter_samples": 4, "shutter_angle": 180, "linear_light": True,
        },
        "dials": {
            "clock": "music", "continuity": "journey",
            "register": register, "text_policy": "type_as_hero",
        },
        "camera": {
            "type": "perspective", "fov": 42,
            "position": {"x": [{"t": 0, "v": -1.2}, {"t": 2, "v": 1.2, "ease": "easeInOut"}], "y": [{"t": 0, "v": 0.5}], "z": [{"t": 0, "v": 7.5}]},
            "target": {"x": [{"t": 0, "v": 0}], "y": [{"t": 0, "v": 0}], "z": [{"t": 0, "v": 0}]},
        },
        "scenes": [{"id": "main", "start_frame": 0, "end_frame": 59}],
        "layers": [
            {"id": "bg", "type": "webgl_bg", "scene_id": "main", "z": -10, "tracks": {"color": [{"t": 0, "v": "#0A0A0F"}]}},
            {"id": "amb", "type": "light_ambient", "scene_id": "main", "z": -5, "tracks": {"intensity": [{"t": 0, "v": 0.9}]}, "props": {"color": "#ffffff"}},
            {"id": "dir", "type": "light_directional", "scene_id": "main", "z": -4,
             "transform": {"x": [{"t": 0, "v": -2}], "y": [{"t": 0, "v": 5}], "z": [{"t": 0, "v": 4}]},
             "tracks": {"intensity": [{"t": 0, "v": 2.4}]}, "props": {"color": "#ffe8d6"}},
            {"id": "grp", "type": "mesh_group", "scene_id": "main", "z": 0,
             "transform": {"rotZ": [{"t": 0, "v": 0}, {"t": 2, "v": 0.25}]}, "tracks": {}},
            {"id": "cube", "type": "mesh_cube", "scene_id": "main", "z": 1,
             "transform": {"x": [{"t": 0, "v": -2.2}], "y": [{"t": 0, "v": 0}], "z": [{"t": 0, "v": 0}], "rotY": [{"t": 0, "v": 0}, {"t": 2, "v": 1.5}]},
             "tracks": {"color": [{"t": 0, "v": "#E2261C"}]}, "props": {"parent_id": "grp", "bevel": True, "size": 1.5}},
            {"id": "floor", "type": "mesh_plane", "scene_id": "main", "z": 2,
             "transform": {"x": [{"t": 0, "v": 0}], "y": [{"t": 0, "v": -1.8}], "z": [{"t": 0, "v": -1}], "rotX": [{"t": 0, "v": -1.2}]},
             "tracks": {"color": [{"t": 0, "v": "#181822"}]}, "props": {"width": 10, "height": 6}},
            {"id": "ctex", "type": "canvas_texture", "scene_id": "main", "z": 3,
             "transform": {"x": [{"t": 0, "v": 2.0}], "y": [{"t": 0, "v": 0.2}], "z": [{"t": 0, "v": 0.2}]},
             "tracks": {"progress": [{"t": 0, "v": 0}, {"t": 2, "v": 1}]},
             "props": {
                 "redraw": redraw, "canvasWidth": 512, "canvasHeight": 512, "planeWidth": 2.6, "planeHeight": 2.6,
                 "bg": "#111118",
                 "shapes": [
                     {"type": "grid", "step": 64, "color": "rgba(255,255,255,0.12)", "scroll": 40},
                     {"type": "bars", "count": 8, "color": "#E2261C", "speed": 5},
                 ],
                 "text": "TEX", "font": "900 120px \"Archivo Black\", sans-serif", "color": "#F4F1EA",
             }},
            {"id": "txt", "type": "text_plane", "scene_id": "main", "z": 4,
             "transform": {"x": [{"t": 0, "v": 0}], "y": [{"t": 0, "v": 1.7}], "z": [{"t": 0, "v": 0.6}]},
             "tracks": {"opacity": [{"t": 0, "v": 1}]},
             "props": {"text": "WEBGL", "font": "900 180px \"Archivo Black\", sans-serif", "color": "#F4F1EA"}},
            {"id": "pts", "type": "particle_field", "scene_id": "main", "z": 5,
             "tracks": {"opacity": [{"t": 0, "v": 0.85}]}, "props": {"count": 80, "color": "#FF5A2E", "size": 0.09, "seed": 7}},
            {"id": "fx", "type": "post_fx", "scene_id": "main", "z": 100,
             "tracks": {"bloom": [{"t": 0, "v": 0.18}], "vignette": [{"t": 0, "v": 0.15}], "grain": [{"t": 0, "v": 0.02}]}},
        ],
        "transitions": [],
        "beats": [],
    }


def run_all():
    with tempfile.TemporaryDirectory() as td:
        tmp = Path(td)

        # 1. Validate both 19-layer Canvas2D and 10-layer WebGL specs against JSON Schema
        c2d_spec = build_all_19_canvas2d_spec("kinetic")
        wgl_spec = build_all_10_webgl_spec("kinetic", "static")
        c2d_path = tmp / "c2d_19.json"
        wgl_path = tmp / "wgl_10.json"
        c2d_path.write_text(json.dumps(c2d_spec), encoding="utf-8")
        wgl_path.write_text(json.dumps(wgl_spec), encoding="utf-8")
        for sp in (c2d_path, wgl_path):
            r = subprocess.run([sys.executable, str(VALIDATOR), str(sp)], capture_output=True, text=True)
            assert r.returncode == 0, f"Schema validation failed for {sp}: {r.stdout} {r.stderr}"

        # 2. Mock brand script via CLI --brand-script (Canvas2D all 19 types across both scenes!)
        brand_js = tmp / "mock_brand.js"
        brand_js.write_text(
            "window.SamuraiBrandLockups = window.SamuraiBrandLockups || {};\n"
            "window.SamuraiBrandLockups.mock_lockup = function(ctx, args) {\n"
            "  ctx.fillStyle = '#E2261C';\n"
            "  ctx.fillRect(args.x - 80, args.y - 30, 160 * args.scaleX, 60 * args.scaleY);\n"
            "};\n",
            encoding="utf-8",
        )
        out_c2d = tmp / "c2d_frames"
        r = subprocess.run([
            sys.executable, str(CLI),
            "--runner", "spec", "--spec", str(c2d_path),
            "--brand-script", str(brand_js),
            "--workers", "1", "--gl-backend", "swiftshader",
            "--ranges", "5,40", "--frames-only", "--frames-dir", str(out_c2d),
        ], capture_output=True, text=True)
        assert r.returncode == 0, f"Canvas2D 19-layer CLI failed:\n{r.stdout}\n{r.stderr}"
        for f in (5, 40):
            img = np.asarray(Image.open(out_c2d / f"frame_{f:05d}.jpg").convert("RGB"))
            assert img.std() > 5.0, f"Canvas2D frame {f} unexpectedly blank"
        print("PASS canvas2d_all_19_layers + --brand-script (scenes s1@f5, s2@f40)")

        # 3. Legacy CLI mode smoke check
        legacy_html = tmp / "legacy.html"
        legacy_html.write_text(
            "<!doctype html><html><body style='margin:0'><canvas id='c' width='1920' height='1080'></canvas>"
            "<script>const ctx=document.getElementById('c').getContext('2d');"
            "window.renderFrame=(t)=>{ctx.fillStyle='#101018';ctx.fillRect(0,0,1920,1080);ctx.fillStyle='#E2261C';ctx.fillRect(100+t*50,100,300,200);};"
            "window.samuraiReady=true;</script></body></html>",
            encoding="utf-8",
        )
        out_leg = tmp / "leg_frames"
        r = subprocess.run([
            sys.executable, str(CLI),
            "--runner", "legacy", "--html", str(legacy_html), "--duration", "1.0", "--fps", "30",
            "--workers", "1", "--gl-backend", "swiftshader",
            "--ranges", "0,10", "--frames-only", "--frames-dir", str(out_leg),
        ], capture_output=True, text=True)
        assert r.returncode == 0, f"Legacy CLI failed:\n{r.stdout}\n{r.stderr}"
        assert (out_leg / "frame_00000.jpg").is_file() and (out_leg / "frame_00010.jpg").is_file()
        print("PASS cli_legacy_mode (--runner legacy)")

        # 4. In-browser strict rejection, statelessness, dials invariance, static vs per_subframe counts
        with sync_playwright() as p:
            b = p.chromium.launch(headless=True, args=GL_ARGS)

            # 4a. Canvas2D unknown-type rejection, missing brand lockup rejection, dials invariance, statelessness
            page = b.new_page(viewport={"width": 1920, "height": 1080})
            page.goto(RUNNER_C2D.resolve().as_uri(), wait_until="load")
            page.add_script_tag(path=str(brand_js))

            bad_c2d = copy.deepcopy(c2d_spec)
            bad_c2d["layers"].append({"id": "bad", "type": "mesh_cube", "z": 99, "tracks": {}})
            err_msg = page.evaluate("""async (s) => {
                try { await window.loadSamuraiSpec(s); return 'NO_ERROR'; }
                catch (e) { return String(e.message || e); }
            }""", bad_c2d)
            assert "Unsupported canvas2d layer type" in err_msg, f"Expected rejection, got: {err_msg}"

            missing_brand = copy.deepcopy(c2d_spec)
            missing_brand["layers"] = [ly for ly in missing_brand["layers"] if ly["id"] == "l_brand"]
            missing_brand["layers"][0]["props"]["lockup"] = "nonexistent_lockup"
            err_brand = page.evaluate("""async (s) => {
                try { await window.loadSamuraiSpec(s); window.renderFrame(0.1); return 'NO_ERROR'; }
                catch (e) { return String(e.message || e); }
            }""", missing_brand)
            assert "not found in window.SamuraiBrandLockups" in err_brand, f"Expected missing lockup error, got: {err_brand}"

            # Stateless + dials invariance on Canvas2D
            c2d_clean = build_all_19_canvas2d_spec("clean")
            page.evaluate("(s) => window.loadSamuraiSpec(s)", c2d_spec)
            page.evaluate("window.renderFrame(0.4)")
            png_a = page.screenshot(type="png")
            page.evaluate("window.renderFrame(1.4)")
            page.evaluate("window.renderFrame(0.4)")
            png_a2 = page.screenshot(type="png")
            page.evaluate("(s) => window.loadSamuraiSpec(s)", c2d_clean)
            page.evaluate("window.renderFrame(0.4)")
            png_clean = page.screenshot(type="png")
            assert png_a == png_a2, "Canvas2D renderFrame(t) not stateless!"
            assert png_a == png_clean, "Canvas2D branched on dials.register!"
            page.close()
            print("PASS canvas2d_contracts (strict rejection, missing lockup error, stateless=EXACT, dials=metadata-only)")

            # 4b. WebGL unknown-type rejection, invalid redraw rejection, statelessness, dials invariance, static vs per_subframe counts
            page = b.new_page(viewport={"width": 1280, "height": 720})
            page.goto(RUNNER_WGL.resolve().as_uri(), wait_until="load")

            bad_wgl = copy.deepcopy(wgl_spec)
            bad_wgl["layers"].append({"id": "bad", "type": "panel_bg", "z": 99, "tracks": {}})
            err_wgl = page.evaluate("""async (s) => {
                try { await window.loadSamuraiSpec(s); return 'NO_ERROR'; }
                catch (e) { return String(e.message || e); }
            }""", bad_wgl)
            assert "Unsupported webgl layer type" in err_wgl, f"Expected webgl rejection, got: {err_wgl}"

            bad_redraw = copy.deepcopy(wgl_spec)
            for ly in bad_redraw["layers"]:
                if ly["type"] == "canvas_texture":
                    ly["props"]["redraw"] = "sometimes"
            err_rd = page.evaluate("""async (s) => {
                try { await window.loadSamuraiSpec(s); return 'NO_ERROR'; }
                catch (e) { return String(e.message || e); }
            }""", bad_redraw)
            assert "Invalid canvas_texture props.redraw" in err_rd, f"Expected redraw rejection, got: {err_rd}"

            # Render static mode (5 frames x 4 shutter = 20 subframes -> 0 subframe uploads!)
            page.evaluate("(s) => window.loadSamuraiSpec(s)", wgl_spec)
            page.evaluate("window.renderFrame(0.5)")
            w_a = page.screenshot(type="png")
            page.evaluate("window.renderFrame(1.6)")
            page.evaluate("window.renderFrame(0.5)")
            w_a2 = page.screenshot(type="png")
            st_static = page.evaluate("() => window.renderFrame.getStats()")
            assert w_a == w_a2, "WebGL renderFrame(t) not stateless!"
            assert st_static["subframeTextureUploads"] == 0, f"Static mode uploaded during subframes: {st_static}"

            # Dials invariance on WebGL
            wgl_clean = build_all_10_webgl_spec("clean", "static")
            page.evaluate("(s) => window.loadSamuraiSpec(s)", wgl_clean)
            page.evaluate("window.renderFrame(0.5)")
            w_clean = page.screenshot(type="png")
            assert w_a == w_clean, "WebGL branched on dials.register!"

            # Per-subframe mode (2 frames x 4 shutter = 8 subframe redraws & uploads!)
            wgl_psf = build_all_10_webgl_spec("kinetic", "per_subframe")
            page.evaluate("(s) => window.loadSamuraiSpec(s)", wgl_psf)
            page.evaluate("window.renderFrame(0.5); window.renderFrame(1.0);")
            st_psf = page.evaluate("() => window.renderFrame.getStats()")
            assert st_psf["subframeTextureUploads"] == 8 and st_psf["subframeTextureRedraws"] == 8, f"Expected 8 subframe uploads, got: {st_psf}"
            page.close()
            b.close()
            print(f"PASS webgl_contracts (all 10 types, strict rejection, stateless=EXACT, dials=metadata-only, static_uploads=0, per_subframe_uploads={st_psf['subframeTextureUploads']})")


if __name__ == "__main__":
    run_all()
