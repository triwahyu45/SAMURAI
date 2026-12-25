# Katana CLI Quickstart (`SAMURAI`)

Minimal command sequence from schema validation to post-render QA. Start from [`templates/minimal_scene_spec.json`](../templates/minimal_scene_spec.json).

## 1. Validate Schema (Strict Draft 2020-12)

Rejects invalid specs with exact JSONPath errors and never silently repairs fields:

```powershell
python -B scripts/validate_spec.py templates/minimal_scene_spec.json
python -B scripts/render_samurai_cli.py --spec templates/minimal_scene_spec.json --validate-only
```

## 2. Check Look-Proof Stills (`--ranges`)

Render a few key frames first before committing to a full video pass:

```powershell
python -B scripts/render_samurai_cli.py `
  --spec project/scene_spec.json `
  --runner spec `
  --frames-dir project/frames `
  --ranges 0,15,45,89 `
  --frames-only `
  --gl-backend swiftshader
```

Use `--gl-backend d3d11` for fast hardware ANGLE rendering on Windows GPUs; lock `--gl-backend swiftshader` for deterministic parity/regression tests.

## 3. Full Render & Audio Mux

```powershell
python -B scripts/render_samurai_cli.py `
  --spec project/scene_spec.json `
  --runner spec `
  --frames-dir project/frames `
  --audio project/mix.wav `
  --out project/output.mp4 `
  --gl-backend d3d11
```

Legacy HTML mode (`window.renderFrame(t)` + `samuraiReady` at custom sizes such as `1080x1920`) omits `--runner spec` and passes `--html <entry.html> --fps 30 --duration <sec>`.

## 4. Audio Loudness & Post-Render QA

- Always pass `level=false` to FFmpeg `alimiter` when mastering (`-af "alimiter=limit=0.85:attack=5:release=50:level=false"`), encode AAC at `320 kb/s`, and target `-14 LUFS ±1` with `TP <= -1.0 dBTP`.
- Run automated post-render checks:

```powershell
python -B scripts/qa_video.py project/output.mp4 --out project/qa
python -B scripts/test_schema_registry_sync.py
```

Inspect `project/qa/hook_sheet.jpg` and `project/qa/phone_sheet.jpg` before final delivery.
