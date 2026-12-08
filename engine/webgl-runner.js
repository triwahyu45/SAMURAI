/**
 * Samurai WebGL Declarative Scene Spec Runner (Three.js ESM)
 * Pure stateless deterministic execution of scene_spec.json via Samurai.Anim.solve & LAYER_REGISTRY_TYPES.webgl.
 * Supports canvas_texture redraw: "static" (default, 0 per-subframe uploads) | "per_subframe".
 * Zero creative decisions (dials = metadata only), strict unknown layer rejection (no silent fallback).
 */
(function (global) {
  'use strict';

  const VALID_REDRAW = new Set(['static', 'per_subframe']);

  function solveTrack(track, t, fallback) {
    if (track === undefined || track === null) return fallback;
    return global.Samurai.Anim.solve(track, t);
  }

  function solveAllTracks(tracks, t) {
    const out = {};
    if (!tracks) return out;
    for (const key of Object.keys(tracks)) {
      out[key] = global.Samurai.Anim.solve(tracks[key], t);
    }
    return out;
  }

  function isVisibleAt(layer, activeScene, t) {
    if (layer.scene_id && activeScene && layer.scene_id !== activeScene.id) return false;
    const vis = solveTrack(layer.tracks && layer.tracks.visible, t, 1);
    return typeof vis === 'boolean' ? vis : vis >= 0.5;
  }

  function applyObjectTransform(obj, layer, t) {
    const tf = layer.transform || {};
    const p = layer.props || {};
    const degMul = p.rotationUnits === 'deg' ? (Math.PI / 180) : 1;
    obj.position.set(
      solveTrack(tf.x, t, p.x || 0),
      solveTrack(tf.y, t, p.y || 0),
      solveTrack(tf.z, t, p.z || 0)
    );
    obj.rotation.set(
      solveTrack(tf.rotX, t, p.rotX || 0) * degMul,
      solveTrack(tf.rotY, t, p.rotY || 0) * degMul,
      solveTrack(tf.rotZ, t, p.rotZ || 0) * degMul
    );
    obj.scale.set(
      solveTrack(tf.scaleX, t, p.scaleX !== undefined ? p.scaleX : 1),
      solveTrack(tf.scaleY, t, p.scaleY !== undefined ? p.scaleY : 1),
      solveTrack(tf.scaleZ, t, p.scaleZ !== undefined ? p.scaleZ : 1)
    );
  }

  function drawCanvasTextureContent(ctx, w, h, p, trSolved, t) {
    ctx.clearRect(0, 0, w, h);
    if (p.bg && p.bg !== 'transparent') {
      ctx.fillStyle = p.bg;
      ctx.fillRect(0, 0, w, h);
    }

    // Optional external workspace drawer hook
    if (p.drawer) {
      const drawers = global.SamuraiCanvasTextureDrawers;
      const fn = drawers && drawers[p.drawer];
      if (typeof fn !== 'function') {
        throw new Error(`canvas_texture drawer "${p.drawer}" not found in window.SamuraiCanvasTextureDrawers`);
      }
      ctx.save();
      fn(ctx, w, h, t, trSolved, p);
      ctx.restore();
      return;
    }

    const progress = trSolved.progress !== undefined ? trSolved.progress : (p.progress !== undefined ? p.progress : 0);

    // Declarative 2D shapes list
    if (Array.isArray(p.shapes)) {
      for (const sh of p.shapes) {
        ctx.save();
        const kind = sh.type || 'rect';
        if (sh.alpha !== undefined) ctx.globalAlpha *= sh.alpha;
        if (kind === 'gradient') {
          const g = ctx.createLinearGradient(0, 0, sh.vertical ? 0 : w, sh.vertical ? h : 0);
          g.addColorStop(0, sh.c1 || '#070709');
          g.addColorStop(1, sh.c2 || '#E2261C');
          ctx.fillStyle = g;
          ctx.fillRect(0, 0, w, h);
        } else if (kind === 'radialGlow') {
          const cx = (sh.cx !== undefined ? sh.cx : 0.5) * w;
          const cy = (sh.cy !== undefined ? sh.cy : 0.5) * h;
          const rad = (sh.r !== undefined ? sh.r : 0.45) * Math.min(w, h);
          const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
          g.addColorStop(0, sh.c1 || 'rgba(226,38,28,0.85)');
          g.addColorStop(1, sh.c2 || 'rgba(0,0,0,0)');
          ctx.fillStyle = g;
          ctx.fillRect(0, 0, w, h);
        } else if (kind === 'grid') {
          const step = sh.step || 48;
          ctx.strokeStyle = sh.color || 'rgba(255,255,255,0.12)';
          ctx.lineWidth = sh.lineWidth || 1.5;
          const shift = sh.scroll ? ((t * sh.scroll) % step) : 0;
          ctx.beginPath();
          for (let gx = shift; gx < w; gx += step) {
            ctx.moveTo(gx, 0); ctx.lineTo(gx, h);
          }
          for (let gy = 0; gy < h; gy += step) {
            ctx.moveTo(0, gy); ctx.lineTo(w, gy);
          }
          ctx.stroke();
        } else if (kind === 'bars') {
          const count = sh.count || 12;
          const bw = (w * 0.8) / count;
          const x0 = w * 0.1;
          ctx.fillStyle = sh.color || '#E2261C';
          for (let i = 0; i < count; i++) {
            const amp = 0.2 + 0.75 * (0.5 + 0.5 * Math.sin(t * (sh.speed || 4.0) + i * 0.65 + progress * 6.283));
            const bh = h * 0.65 * amp;
            ctx.fillRect(x0 + i * bw + bw * 0.15, h * 0.85 - bh, bw * 0.7, bh);
          }
        } else if (kind === 'rect' || kind === 'roundRect') {
          const rx = sh.x !== undefined ? sh.x : w * 0.1;
          const ry = sh.y !== undefined ? sh.y : h * 0.1;
          const rw = sh.w !== undefined ? sh.w : w * 0.8;
          const rh = sh.h !== undefined ? sh.h : h * 0.8;
          ctx.beginPath();
          if (kind === 'roundRect') ctx.roundRect(rx, ry, rw, rh, sh.radius || 16);
          else ctx.rect(rx, ry, rw, rh);
          if (sh.fill) { ctx.fillStyle = sh.fill; ctx.fill(); }
          if (sh.stroke) { ctx.strokeStyle = sh.stroke; ctx.lineWidth = sh.lineWidth || 3; ctx.stroke(); }
        } else if (kind === 'circle' || kind === 'ring') {
          const cx = sh.cx !== undefined ? sh.cx : w / 2;
          const cy = sh.cy !== undefined ? sh.cy : h / 2;
          const rad = (sh.r !== undefined ? sh.r : Math.min(w, h) * 0.25) * (sh.pulse ? (1 + 0.12 * Math.sin(t * 6)) : 1);
          ctx.beginPath();
          ctx.arc(cx, cy, Math.max(1, rad), 0, Math.PI * 2);
          if (kind === 'circle' && (sh.fill || !sh.stroke)) {
            ctx.fillStyle = sh.fill || '#E2261C';
            ctx.fill();
          }
          if (sh.stroke || kind === 'ring') {
            ctx.strokeStyle = sh.stroke || '#F4F1EA';
            ctx.lineWidth = sh.lineWidth || 4;
            ctx.stroke();
          }
        } else if (kind === 'line') {
          ctx.strokeStyle = sh.color || '#F4F1EA';
          ctx.lineWidth = sh.lineWidth || 3;
          ctx.beginPath();
          ctx.moveTo(sh.x1 || 0, sh.y1 || 0);
          ctx.lineTo(sh.x2 !== undefined ? sh.x2 : w, sh.y2 !== undefined ? sh.y2 : h);
          ctx.stroke();
        } else if (kind === 'text') {
          ctx.font = sh.font || '900 96px "Archivo Black", sans-serif';
          ctx.fillStyle = sh.color || '#F4F1EA';
          ctx.textAlign = sh.align || 'center';
          ctx.textBaseline = sh.baseline || 'middle';
          ctx.fillText(String(sh.text || ''), sh.x !== undefined ? sh.x : w / 2, sh.y !== undefined ? sh.y : h / 2);
        }
        ctx.restore();
      }
    }

    if (p.text !== undefined && p.text !== null && p.text !== '') {
      ctx.save();
      const font = p.font || '900 180px "Archivo Black", sans-serif';
      const color = trSolved.color !== undefined ? trSolved.color : (p.color || '#F4F1EA');
      ctx.font = font;
      ctx.textAlign = p.align || 'center';
      ctx.textBaseline = p.baseline || 'middle';
      ctx.translate(w / 2, h / 2);
      const sx = p.textScaleX !== undefined ? p.textScaleX : 1.0;
      if (sx !== 1.0) ctx.scale(sx, 1.0);
      if (p.strokeColor) {
        ctx.strokeStyle = p.strokeColor;
        ctx.lineWidth = p.strokeWidth || 4;
        ctx.strokeText(String(p.text), 0, 0);
      }
      ctx.fillStyle = color;
      ctx.fillText(String(p.text), 0, 0);
      ctx.restore();
    }
  }

  function makeBeveledCubeGeo(THREE, w, h, d) {
    const hw = w * 0.46;
    const hh = h * 0.46;
    const r = Math.min(w, h) * 0.05;
    const shape = new THREE.Shape();
    shape.moveTo(-hw + r, -hh);
    shape.lineTo(hw - r, -hh);
    shape.quadraticCurveTo(hw, -hh, hw, -hh + r);
    shape.lineTo(hw, hh - r);
    shape.quadraticCurveTo(hw, hh, hw - r, hh);
    shape.lineTo(-hw + r, hh);
    shape.quadraticCurveTo(-hw, hh, -hw, hh - r);
    shape.lineTo(-hw, -hh + r);
    shape.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: d * 0.88,
      bevelEnabled: true,
      bevelThickness: d * 0.06,
      bevelSize: Math.min(w, h) * 0.04,
      bevelSegments: 3,
    });
    geo.center();
    return geo;
  }

  function buildWebGLLayer(THREE, layer, scene, stats) {
    const p = layer.props || {};
    const type = layer.type;

    if (type === 'webgl_bg') {
      const color = new THREE.Color(p.color || '#070709');
      const fog = p.fogColor ? new THREE.Fog(p.fogColor, p.fogNear || 4, p.fogFar || 24) : null;
      return {
        layer,
        object: null,
        update(t, visible) {
          if (!visible) return;
          const col = solveTrack(layer.tracks && layer.tracks.color, t, p.color || '#070709');
          color.set(col);
          scene.background = color;
          scene.fog = fog;
        },
      };
    }

    if (type === 'light_ambient') {
      const light = new THREE.AmbientLight(p.color || '#ffffff', p.intensity !== undefined ? p.intensity : 1.0);
      return {
        layer,
        object: light,
        update(t, visible) {
          light.visible = visible;
          if (!visible) return;
          const col = solveTrack(layer.tracks && layer.tracks.color, t, p.color || '#ffffff');
          light.color.set(col);
          light.intensity = solveTrack(layer.tracks && layer.tracks.intensity, t, p.intensity !== undefined ? p.intensity : 1.0);
        },
      };
    }

    if (type === 'light_directional') {
      const light = new THREE.DirectionalLight(p.color || '#ffffff', p.intensity !== undefined ? p.intensity : 2.2);
      if (Array.isArray(p.target) && p.target.length >= 3) {
        light.target.position.set(p.target[0], p.target[1], p.target[2]);
      }
      scene.add(light.target);
      return {
        layer,
        object: light,
        update(t, visible) {
          light.visible = visible;
          if (!visible) return;
          const tf = layer.transform || {};
          light.position.set(
            solveTrack(tf.x, t, p.x !== undefined ? p.x : 2),
            solveTrack(tf.y, t, p.y !== undefined ? p.y : 4),
            solveTrack(tf.z, t, p.z !== undefined ? p.z : 3)
          );
          const col = solveTrack(layer.tracks && layer.tracks.color, t, p.color || '#ffffff');
          light.color.set(col);
          light.intensity = solveTrack(layer.tracks && layer.tracks.intensity, t, p.intensity !== undefined ? p.intensity : 2.2);
        },
      };
    }

    if (type === 'mesh_cube') {
      const w = p.width || p.size || 1.6;
      const h = p.height || p.size || 1.6;
      const d = p.depth || p.size || 1.6;
      const geo = p.bevel ? makeBeveledCubeGeo(THREE, w, h, d) : new THREE.BoxGeometry(w, h, d);
      const mat = p.unlit
        ? new THREE.MeshBasicMaterial({ color: p.color || '#E2261C', wireframe: !!p.wireframe, transparent: true })
        : new THREE.MeshStandardMaterial({
            color: p.color || '#E2261C',
            roughness: p.roughness !== undefined ? p.roughness : 0.32,
            metalness: p.metalness !== undefined ? p.metalness : 0.08,
            wireframe: !!p.wireframe,
            transparent: true,
          });
      const mesh = new THREE.Mesh(geo, mat);
      return {
        layer,
        object: mesh,
        update(t, visible) {
          mesh.visible = visible;
          if (!visible) return;
          applyObjectTransform(mesh, layer, t);
          const tr = layer.tracks || {};
          mat.color.set(solveTrack(tr.color, t, p.color || '#E2261C'));
          const op = solveTrack(tr.opacity, t, solveTrack(tr.alpha, t, p.opacity !== undefined ? p.opacity : 1));
          mat.opacity = global.Samurai.clamp(op, 0, 1);
          if (!p.unlit) {
            if (tr.emissive || p.emissive) mat.emissive.set(solveTrack(tr.emissive, t, p.emissive || '#000000'));
            if (tr.emissiveIntensity !== undefined || p.emissiveIntensity !== undefined) {
              mat.emissiveIntensity = solveTrack(tr.emissiveIntensity, t, p.emissiveIntensity || 0);
            }
          }
        },
      };
    }

    if (type === 'mesh_plane') {
      const geo = new THREE.PlaneGeometry(p.width || 4, p.height || 2.25, p.widthSegments || 1, p.heightSegments || 1);
      const side = p.doubleSide === false ? THREE.FrontSide : THREE.DoubleSide;
      const mat = p.unlit
        ? new THREE.MeshBasicMaterial({ color: p.color || '#F4F1EA', side, wireframe: !!p.wireframe, transparent: true })
        : new THREE.MeshStandardMaterial({
            color: p.color || '#F4F1EA',
            roughness: p.roughness !== undefined ? p.roughness : 0.5,
            metalness: p.metalness !== undefined ? p.metalness : 0.05,
            side,
            wireframe: !!p.wireframe,
            transparent: true,
          });
      const mesh = new THREE.Mesh(geo, mat);
      return {
        layer,
        object: mesh,
        update(t, visible) {
          mesh.visible = visible;
          if (!visible) return;
          applyObjectTransform(mesh, layer, t);
          const tr = layer.tracks || {};
          mat.color.set(solveTrack(tr.color, t, p.color || '#F4F1EA'));
          const op = solveTrack(tr.opacity, t, solveTrack(tr.alpha, t, p.opacity !== undefined ? p.opacity : 1));
          mat.opacity = global.Samurai.clamp(op, 0, 1);
        },
      };
    }

    if (type === 'mesh_group') {
      const grp = new THREE.Group();
      return {
        layer,
        object: grp,
        update(t, visible) {
          grp.visible = visible;
          if (!visible) return;
          applyObjectTransform(grp, layer, t);
        },
      };
    }

    if (type === 'text_plane' || type === 'canvas_texture') {
      const redraw = p.redraw !== undefined ? p.redraw : 'static';
      if (!VALID_REDRAW.has(redraw)) {
        throw new Error(`Invalid ${type} props.redraw="${redraw}" (expected "static" or "per_subframe")`);
      }
      const cw = p.canvasWidth || (type === 'text_plane' ? 1024 : 512);
      const ch = p.canvasHeight || (type === 'text_plane' ? 512 : 512);
      const pw = p.planeWidth || (type === 'text_plane' ? 4.0 : 4.0);
      const ph = p.planeHeight || (type === 'text_plane' ? 2.0 : (pw * (ch / cw)));

      const texCanvas = document.createElement('canvas');
      texCanvas.width = cw;
      texCanvas.height = ch;
      const texCtx = texCanvas.getContext('2d');

      const texture = new THREE.CanvasTexture(texCanvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.generateMipmaps = p.mipmaps === true;
      texture.minFilter = p.mipmaps === true ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
      texture.magFilter = THREE.LinearFilter;

      // Initial draw & single static upload at build time
      drawCanvasTextureContent(texCtx, cw, ch, p, solveAllTracks(layer.tracks, 0), 0);
      texture.needsUpdate = true;
      stats.initialTextureUploads += 1;

      const geo = new THREE.PlaneGeometry(pw, ph);
      const side = p.doubleSide === false ? THREE.FrontSide : THREE.DoubleSide;
      const mat = p.lit
        ? new THREE.MeshStandardMaterial({ map: texture, transparent: true, side, roughness: p.roughness ?? 0.4, metalness: p.metalness ?? 0.05 })
        : new THREE.MeshBasicMaterial({ map: texture, transparent: true, side });
      const mesh = new THREE.Mesh(geo, mat);

      return {
        layer,
        object: mesh,
        update(t, visible) {
          mesh.visible = visible;
          if (!visible) return;
          applyObjectTransform(mesh, layer, t);
          const tr = layer.tracks || {};
          const op = solveTrack(tr.opacity, t, solveTrack(tr.alpha, t, p.opacity !== undefined ? p.opacity : 1));
          mat.opacity = global.Samurai.clamp(op, 0, 1);
          if (redraw === 'per_subframe') {
            drawCanvasTextureContent(texCtx, cw, ch, p, solveAllTracks(tr, t), t);
            texture.needsUpdate = true;
            stats.subframeTextureRedraws += 1;
            stats.subframeTextureUploads += 1;
          }
        },
      };
    }

    if (type === 'particle_field') {
      const S = global.Samurai;
      const count = Math.max(1, Math.round(p.count || 120));
      const spreadX = p.spreadX || 10;
      const spreadY = p.spreadY || 6;
      const spreadZ = p.spreadZ || 6;
      const seed = p.seed !== undefined ? p.seed : 42;
      const basePos = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        basePos[i * 3] = (S.seededRand(seed + i * 3 + 1) - 0.5) * spreadX;
        basePos[i * 3 + 1] = (S.seededRand(seed + i * 3 + 2) - 0.5) * spreadY;
        basePos[i * 3 + 2] = (S.seededRand(seed + i * 3 + 3) - 0.5) * spreadZ;
      }
      const geo = new THREE.BufferGeometry();
      const posAttr = new THREE.BufferAttribute(new Float32Array(basePos), 3);
      geo.setAttribute('position', posAttr);
      const mat = new THREE.PointsMaterial({
        color: p.color || '#FF5A2E',
        size: p.size !== undefined ? p.size : 0.08,
        transparent: true,
        opacity: p.opacity !== undefined ? p.opacity : 0.85,
        depthWrite: false,
      });
      const pts = new THREE.Points(geo, mat);
      const driftSpeed = p.driftSpeed !== undefined ? p.driftSpeed : 0.35;
      return {
        layer,
        object: pts,
        update(t, visible) {
          pts.visible = visible;
          if (!visible) return;
          applyObjectTransform(pts, layer, t);
          const tr = layer.tracks || {};
          mat.color.set(solveTrack(tr.color, t, p.color || '#FF5A2E'));
          mat.opacity = global.Samurai.clamp(solveTrack(tr.opacity, t, solveTrack(tr.alpha, t, p.opacity !== undefined ? p.opacity : 0.85)), 0, 1);
          const arr = posAttr.array;
          for (let i = 0; i < count; i++) {
            const idx = i * 3;
            const phase = i * 0.73;
            arr[idx] = basePos[idx] + Math.sin(t * 1.1 + phase) * 0.12;
            const yShift = ((basePos[idx + 1] + spreadY * 0.5 + t * driftSpeed * (0.5 + (i % 5) * 0.15)) % spreadY) - spreadY * 0.5;
            arr[idx + 1] = yShift;
            arr[idx + 2] = basePos[idx + 2] + Math.cos(t * 0.9 + phase) * 0.1;
          }
          posAttr.needsUpdate = true;
        },
      };
    }

    if (type === 'post_fx') {
      return {
        layer,
        object: null,
        isPostFx: true,
        evalPostFx(t, visible) {
          if (!visible) return null;
          const tr = layer.tracks || {};
          return {
            bloom: solveTrack(tr.bloom, t, p.bloom || 0),
            chromatic_aberration: solveTrack(tr.chromatic_aberration, t, p.chromatic_aberration || 0),
            vignette: solveTrack(tr.vignette, t, p.vignette || 0),
            grain: solveTrack(tr.grain, t, p.grain || 0),
          };
        },
        update() {},
      };
    }

    throw new Error(`Unsupported webgl layer type: "${type}" (no silent fallback)`);
  }

  function applyPostFxPass(ctx, W, H, t, fps, fx) {
    const S = global.Samurai;
    if (!fx) return;
    if (fx.chromatic_aberration > 0.0001) {
      const shiftPx = Math.max(1, Math.round(fx.chromatic_aberration * W));
      const tmp = document.createElement('canvas');
      tmp.width = W;
      tmp.height = H;
      const tctx = tmp.getContext('2d');
      tctx.drawImage(ctx.canvas, 0, 0);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.22;
      ctx.drawImage(tmp, shiftPx, 0);
      ctx.drawImage(tmp, -shiftPx, 0);
      ctx.restore();
    }
    if (fx.bloom > 0 || fx.vignette > 0 || fx.grain > 0) {
      S.applyOpticalFinish(ctx, t * (fps / 30), {
        bloomAlpha: fx.bloom || 0,
        vignetteAlpha: fx.vignette || 0,
        grainAlpha: fx.grain || 0,
      });
    }
  }

  function collectTimelineConfig(spec) {
    const transitions = spec.transitions || [];
    const hmWindows = [];
    const cutsSet = new Set();
    let hmSamples = 12;
    let hmAngle = 280;
    for (const sc of spec.scenes || []) cutsSet.add(sc.start_frame);
    for (const tr of transitions) {
      const tp = tr.params || {};
      if (!tp.no_cut && typeof tr.at_frame === 'number') cutsSet.add(tr.at_frame);
      if (Array.isArray(tp.scene_cuts)) tp.scene_cuts.forEach((c) => cutsSet.add(c));
      if (Array.isArray(tp.high_motion_windows)) {
        tp.high_motion_windows.forEach((win) => { if (Array.isArray(win) && win.length >= 2) hmWindows.push(win); });
      }
      if (typeof tp.high_motion_samples === 'number') hmSamples = tp.high_motion_samples;
      if (typeof tp.high_motion_angle === 'number') hmAngle = tp.high_motion_angle;
    }
    return { hmWindows, hmSamples, hmAngle, sceneCuts: Array.from(cutsSet).sort((a, b) => a - b) };
  }

  function findActiveScene(scenesSorted, f) {
    for (let i = scenesSorted.length - 1; i >= 0; i--) {
      const sc = scenesSorted[i];
      if (f >= sc.start_frame - 1e-4 && f <= sc.end_frame + 0.5) return sc;
    }
    for (let i = scenesSorted.length - 1; i >= 0; i--) {
      if (f >= scenesSorted[i].start_frame - 1e-4) return scenesSorted[i];
    }
    return scenesSorted[0];
  }

  function createWebGLRunner(canvasEl, spec) {
    const S = global.Samurai;
    const THREE = global.THREE;
    if (!THREE) {
      throw new Error('WebGLRunner requires vendored THREE (engine/three.module.min.js)');
    }
    if (!spec || !spec.meta || spec.meta.renderer !== 'webgl') {
      throw new Error(`WebGLRunner requires meta.renderer === "webgl", got "${spec && spec.meta && spec.meta.renderer}"`);
    }

    const allowed = new Set(S.LAYER_REGISTRY_TYPES.webgl);
    for (const layer of spec.layers) {
      if (!allowed.has(layer.type)) {
        throw new Error(`Unsupported webgl layer type: "${layer.type}" (no silent fallback)`);
      }
      if ((layer.type === 'canvas_texture' || layer.type === 'text_plane') && layer.props && layer.props.redraw !== undefined) {
        if (!VALID_REDRAW.has(layer.props.redraw)) {
          throw new Error(`Invalid ${layer.type} props.redraw="${layer.props.redraw}" (expected "static" or "per_subframe")`);
        }
      }
    }

    const W = spec.meta.width || 1920;
    const H = spec.meta.height || 1080;
    const fps = spec.meta.fps || 30;
    const shutterSamples = spec.meta.shutter_samples || 4;
    const shutterAngle = spec.meta.shutter_angle !== undefined ? spec.meta.shutter_angle : 180;
    const { hmWindows, hmSamples, hmAngle, sceneCuts } = collectTimelineConfig(spec);
    const scenesSorted = [...spec.scenes].sort((a, b) => a.start_frame - b.start_frame);

    const mainCtx = canvasEl.getContext('2d');
    const glCanvas = document.createElement('canvas');
    glCanvas.width = W;
    glCanvas.height = H;

    const renderer = new THREE.WebGLRenderer({
      canvas: glCanvas,
      antialias: true,
      alpha: false,
      preserveDrawingBuffer: true,
    });
    renderer.setPixelRatio(1);
    renderer.setSize(W, H, false);
    if (THREE.SRGBColorSpace) {
      renderer.outputColorSpace = THREE.SRGBColorSpace;
    }

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#070709');

    const camSpec = spec.camera || { type: 'perspective', fov: 45, position: {} };
    let camera;
    if (camSpec.type === 'ortho2d') {
      const halfH = 5;
      const halfW = halfH * (W / H);
      camera = new THREE.OrthographicCamera(-halfW, halfW, halfH, -halfH, 0.05, 500);
    } else {
      camera = new THREE.PerspectiveCamera(camSpec.fov || 45, W / H, 0.05, 500);
    }

    const stats = {
      framesRendered: 0,
      subframesRendered: 0,
      initialTextureUploads: 0,
      subframeTextureRedraws: 0,
      subframeTextureUploads: 0,
    };

    const sortedLayers = [...spec.layers].sort((a, b) => (a.z || 0) - (b.z || 0));
    const entries = sortedLayers.map((ly) => buildWebGLLayer(THREE, ly, scene, stats));
    const entryById = new Map(entries.map((e) => [e.layer.id, e]));

    // Attach scene objects (respecting optional props.parent_id for mesh_group)
    for (const ent of entries) {
      if (!ent.object) continue;
      const pid = ent.layer.props && ent.layer.props.parent_id;
      const parentEnt = pid ? entryById.get(pid) : null;
      if (parentEnt && parentEnt.object) {
        parentEnt.object.add(ent.object);
      } else {
        scene.add(ent.object);
      }
    }

    // Add neutral studio lights ONLY if spec defines zero explicit light layers
    const hasExplicitLights = spec.layers.some((l) => l.type === 'light_ambient' || l.type === 'light_directional');
    if (!hasExplicitLights) {
      scene.add(new THREE.AmbientLight(0xffffff, 1.15));
      const key = new THREE.DirectionalLight(0xfff0e4, 2.4);
      key.position.set(-1.5, 4.5, 4.0);
      scene.add(key);
      const rim = new THREE.DirectionalLight(0xff8070, 0.65);
      rim.position.set(3.5, -1.5, 2.5);
      scene.add(rim);
    }

    const postFxEntries = entries.filter((e) => e.isPostFx);

    function updateCameraAt(tk) {
      const pos = camSpec.position || {};
      camera.position.set(
        solveTrack(pos.x, tk, 0),
        solveTrack(pos.y, tk, 0),
        solveTrack(pos.z, tk, 6)
      );
      if (camSpec.target) {
        camera.lookAt(
          solveTrack(camSpec.target.x, tk, 0),
          solveTrack(camSpec.target.y, tk, 0),
          solveTrack(camSpec.target.z, tk, 0)
        );
      } else {
        camera.rotation.set(0, 0, 0);
      }
      if (camSpec.rotZ !== undefined) {
        camera.rotation.z += solveTrack(camSpec.rotZ, tk, 0);
      }
      if (camSpec.zoom !== undefined) {
        const z = solveTrack(camSpec.zoom, tk, 1);
        if (camera.zoom !== z) {
          camera.zoom = z;
          camera.updateProjectionMatrix();
        }
      }
    }

    function renderFrame(t) {
      const fCur = t * fps;
      let cutF = 0;
      for (let i = 0; i < sceneCuts.length; i++) {
        if (sceneCuts[i] <= fCur + 0.001) cutF = sceneCuts[i];
        else break;
      }
      const minT = cutF / fps;
      const isHigh = hmWindows.some(([a, b]) => fCur >= a && fCur <= b);
      const samples = isHigh ? hmSamples : shutterSamples;
      const angle = isHigh ? hmAngle : shutterAngle;
      const shutterDt = (angle / 360) / fps;

      mainCtx.clearRect(0, 0, W, H);
      for (let k = 0; k < samples; k++) {
        const tk = Math.max(minT, t - (k / samples) * shutterDt);
        const fk = tk * fps;
        const activeScene = findActiveScene(scenesSorted, fk);
        updateCameraAt(tk);
        for (const ent of entries) {
          ent.update(tk, isVisibleAt(ent.layer, activeScene, tk));
        }
        renderer.render(scene, camera);
        stats.subframesRendered += 1;

        mainCtx.save();
        mainCtx.globalAlpha = 1 / (k + 1);
        mainCtx.drawImage(glCanvas, 0, 0, W, H);
        mainCtx.restore();
      }

      if (postFxEntries.length > 0) {
        const activeScene = findActiveScene(scenesSorted, fCur);
        for (const pe of postFxEntries) {
          const fx = pe.evalPostFx(t, isVisibleAt(pe.layer, activeScene, t));
          if (fx) applyPostFxPass(mainCtx, W, H, t, fps, fx);
        }
      }

      stats.framesRendered += 1;
    }

    renderFrame.getStats = () => ({ ...stats });
    renderFrame.resetStats = () => {
      stats.framesRendered = 0;
      stats.subframesRendered = 0;
      stats.subframeTextureRedraws = 0;
      stats.subframeTextureUploads = 0;
    };
    renderFrame.dispose = () => renderer.dispose();
    global.SamuraiWebGLStats = renderFrame.getStats;
    return renderFrame;
  }

  global.SamuraiWebGLRunner = { createWebGLRunner };
})(window);
