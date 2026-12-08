"""
Benchmark WebGL canvas_texture GPU upload cost: props.redraw = "static" vs "per_subframe".
Measures wall-clock ms/frame, runner texture upload counters, and instrumented WebGL texImage2D/texSubImage2D calls.
"""
import argparse
import json
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
RUNNER_WGL = ROOT / "engine" / "runner_webgl.html"

GL_BACKEND_ARGS = {
    "d3d11": ["--allow-file-access-from-files", "--enable-webgl", "--use-gl=angle", "--use-angle=d3d11", "--ignore-gpu-blocklist"],
    "swiftshader": ["--allow-file-access-from-files", "--enable-webgl", "--use-gl=angle", "--use-angle=swiftshader"],
}


def make_bench_spec(redraw: str, tex_size: int = 1024, shutter_samples: int = 4, frames: int = 30) -> dict:
    return {
        "meta": {
            "fps": 30, "width": 1920, "height": 1080, "duration_frames": frames,
            "audio_path": None, "clock_source": "music", "renderer": "webgl",
            "shutter_samples": shutter_samples, "shutter_angle": 180, "linear_light": True,
        },
        "dials": {"clock": "music", "continuity": "journey", "register": "kinetic", "text_policy": "type_as_hero"},
        "camera": {
            "type": "perspective", "fov": 42,
            "position": {"x": [{"t": 0, "v": -0.6}, {"t": frames / 30, "v": 0.6}], "y": [{"t": 0, "v": 0.2}], "z": [{"t": 0, "v": 6.5}]},
            "target": {"x": [{"t": 0, "v": 0}], "y": [{"t": 0, "v": 0}], "z": [{"t": 0, "v": 0}]},
        },
        "scenes": [{"id": "bench", "start_frame": 0, "end_frame": frames - 1}],
        "layers": [
            {"id": "bg", "type": "webgl_bg", "scene_id": "bench", "z": -10, "tracks": {"color": [{"t": 0, "v": "#070709"}]}},
            {"id": "amb", "type": "light_ambient", "scene_id": "bench", "z": -2, "tracks": {"intensity": [{"t": 0, "v": 1.0}]}},
            {"id": "tex_panel", "type": "canvas_texture", "scene_id": "bench", "z": 1,
             "transform": {
                 "x": [{"t": 0, "v": 0}], "y": [{"t": 0, "v": 0}], "z": [{"t": 0, "v": 0}],
                 "rotY": [{"t": 0, "v": -0.25}, {"t": frames / 30, "v": 0.25}],
             },
             "tracks": {"progress": [{"t": 0, "v": 0}, {"t": frames / 30, "v": 1}]},
             "props": {
                 "redraw": redraw,
                 "canvasWidth": tex_size, "canvasHeight": tex_size,
                 "planeWidth": 4.8, "planeHeight": 4.8,
                 "bg": "#0F0F15",
                 "shapes": [
                     {"type": "grid", "step": 48, "color": "rgba(255,255,255,0.14)", "scroll": 60},
                     {"type": "radialGlow", "cx": 0.5, "cy": 0.5, "r": 0.45, "c1": "rgba(226,38,28,0.6)"},
                     {"type": "bars", "count": 16, "color": "#E2261C", "speed": 6.0},
                 ],
                 "text": "SAMURAI", "font": "900 130px \"Archivo Black\", sans-serif", "color": "#F4F1EA",
             }},
        ],
        "transitions": [],
        "beats": [],
    }


def run_mode(gl_backend: str, redraw: str, tex_size: int, shutter_samples: int, frames: int) -> dict:
    spec = make_bench_spec(redraw, tex_size, shutter_samples, frames)
    with sync_playwright() as p:
        b = p.chromium.launch(headless=True, args=GL_BACKEND_ARGS[gl_backend])
        page = b.new_page(viewport={"width": 1920, "height": 1080})
        # Instrument WebGL texImage2D / texSubImage2D before runner creates WebGL context
        page.add_init_script("""(() => {
            window.__glUploads = { texImage2D: 0, texSubImage2D: 0 };
            for (const Proto of [window.WebGLRenderingContext && window.WebGLRenderingContext.prototype, window.WebGL2RenderingContext && window.WebGL2RenderingContext.prototype]) {
                if (!Proto) continue;
                const origTex = Proto.texImage2D;
                Proto.texImage2D = function(...args) { window.__glUploads.texImage2D++; return origTex.apply(this, args); };
                const origSub = Proto.texSubImage2D;
                Proto.texSubImage2D = function(...args) { window.__glUploads.texSubImage2D++; return origSub.apply(this, args); };
            }
        })();""")
        page.goto(RUNNER_WGL.resolve().as_uri(), wait_until="load")
        page.evaluate("(s) => window.loadSamuraiSpec(s)", spec)
        page.wait_for_function("window.samuraiReady === true", timeout=20000)
        # Warm-up 1 frame (performs initial static GPU upload!)
        page.evaluate("window.renderFrame(0.0)")
        uploads_after_warmup = page.evaluate("() => ({ ...window.__glUploads })")
        page.evaluate("() => { window.__glUploads.texImage2D = 0; window.__glUploads.texSubImage2D = 0; window.renderFrame.resetStats(); }")

        t0 = time.perf_counter()
        bench_out = page.evaluate("""(n) => {
            const ctx = document.getElementById('stage').getContext('2d');
            let sumLuma = 0;
            const s = performance.now();
            for (let i = 0; i < n; i++) {
                window.renderFrame(i / 30);
                // Force full GPU command-buffer + 2D composite flush (matches real frame readback)
                const px = ctx.getImageData(960, 540, 1, 1).data;
                sumLuma += px[0] + px[1] + px[2];
            }
            return { jsMs: performance.now() - s, sumLuma };
        }""", frames)
        js_ms = bench_out["jsMs"]
        assert bench_out["sumLuma"] > 0, "WebGL benchmark center pixel was unexpectedly black!"
        wall_ms = (time.perf_counter() - t0) * 1000.0
        stats = page.evaluate("() => window.renderFrame.getStats()")
        gl_uploads = page.evaluate("() => ({ ...window.__glUploads })")
        b.close()

    total_gl_uploads = gl_uploads["texImage2D"] + gl_uploads["texSubImage2D"]
    return {
        "redraw": redraw,
        "gl_backend": gl_backend,
        "tex_size": f"{tex_size}x{tex_size}",
        "frames": frames,
        "subframes": stats["subframesRendered"],
        "js_total_ms": round(js_ms, 2),
        "wall_total_ms": round(wall_ms, 2),
        "ms_per_frame": round(js_ms / frames, 2),
        "ms_per_subframe": round(js_ms / max(1, stats["subframesRendered"]), 2),
        "warmup_gl_uploads": uploads_after_warmup["texImage2D"] + uploads_after_warmup["texSubImage2D"],
        "loop_gl_uploads": total_gl_uploads,
        "runner_subframe_uploads": stats["subframeTextureUploads"],
    }


def main():
    ap = argparse.ArgumentParser(description="Benchmark WebGL canvas_texture static vs per_subframe upload cost")
    ap.add_argument("--gl-backend", choices=["swiftshader", "d3d11"], default="swiftshader")
    ap.add_argument("--tex-size", type=int, default=1024)
    ap.add_argument("--shutter-samples", type=int, default=4)
    ap.add_argument("--frames", type=int, default=20)
    args = ap.parse_args()

    res_static = run_mode(args.gl_backend, "static", args.tex_size, args.shutter_samples, args.frames)
    res_psf = run_mode(args.gl_backend, "per_subframe", args.tex_size, args.shutter_samples, args.frames)

    speedup = res_psf["js_total_ms"] / max(0.01, res_static["js_total_ms"])
    delta_ms = res_psf["ms_per_frame"] - res_static["ms_per_frame"]
    print(f"=== WebGL canvas_texture Upload-Cost Benchmark ({args.gl_backend}, {args.tex_size}x{args.tex_size}, {args.frames}f x {args.shutter_samples}x shutter) ===")
    for r in (res_static, res_psf):
        print(
            f"  {r['redraw']:12s} | total={r['js_total_ms']:8.2f}ms | {r['ms_per_frame']:6.2f} ms/frame ({r['ms_per_subframe']:5.2f} ms/subf) "
            f"| warmup_gl_uploads={r['warmup_gl_uploads']} | loop_gl_uploads={r['loop_gl_uploads']} | runner_subf_uploads={r['runner_subframe_uploads']}"
        )
    print(f"  DELTA        | per_subframe overhead = +{delta_ms:.2f} ms/frame ({speedup:.2f}x slower than static)")
    assert res_static["loop_gl_uploads"] == 0 and res_static["runner_subframe_uploads"] == 0, "Static mode had unexpected loop uploads!"
    assert res_psf["loop_gl_uploads"] >= res_psf["subframes"], "per_subframe mode did not trigger per-subframe GL uploads!"
    print("PASS bench_webgl_upload")


if __name__ == "__main__":
    main()
