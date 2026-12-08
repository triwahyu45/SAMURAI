/**
 * Samurai Canvas2D Declarative Scene Spec Runner
 * Pure stateless deterministic execution of scene_spec.json via Samurai.Anim.solve & LAYER_REGISTRY_TYPES.canvas2d.
 * Zero creative decisions (dials = metadata only), zero silent fallback on unknown renderer or layer types.
 */
(function (global) {
  'use strict';

  const VALID_SHAPES = new Set([
    'rect', 'roundRect', 'pill', 'circle', 'ellipse',
    'ring', 'triangle', 'polygon', 'starburst', 'line', 'path2d', 'cube3d',
  ]);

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

  function mergeOpts(p) {
    if (!p) return {};
    const { opts, ...rest } = p;
    return opts ? { ...rest, ...opts } : { ...rest };
  }

  function resolveTransform(layer, t, defX, defY) {
    const tf = layer.transform || {};
    const tr = layer.tracks || {};
    const p = layer.props || {};
    const x = solveTrack(tf.x, t, solveTrack(tr.x, t, p.x !== undefined ? p.x : (p.cx !== undefined ? p.cx : defX)));
    const y = solveTrack(tf.y, t, solveTrack(tr.y, t, p.y !== undefined ? p.y : (p.cy !== undefined ? p.cy : defY)));
    const scale = solveTrack(tr.scale, t, p.scale !== undefined ? p.scale : 1);
    const rawSX = solveTrack(tf.scaleX, t, solveTrack(tr.scaleX, t, undefined));
    const rawSY = solveTrack(tf.scaleY, t, solveTrack(tr.scaleY, t, undefined));
    const rot = solveTrack(
      tf.rotZ, t,
      solveTrack(tf.rot, t, solveTrack(tr.rotZ, t, solveTrack(tr.rot, t, p.rotDeg !== undefined ? p.rotDeg : (p.rot !== undefined ? p.rot : 0))))
    );
    const alpha = solveTrack(
      tr.alpha, t,
      solveTrack(tr.opacity, t, p.alpha !== undefined ? p.alpha : (p.opacity !== undefined ? p.opacity : undefined))
    );
    return { x, y, scale, rawSX, rawSY, rot, alpha };
  }

  function applyScaleOpt(opts, rawSX, rawSY, scale) {
    const out = { ...opts };
    if (rawSX !== undefined) {
      out.scaleX = rawSX * scale;
    } else if (scale !== 1) {
      out.scaleX = (out.scaleX !== undefined ? out.scaleX : 1.28) * scale;
    }
    if (rawSY !== undefined) {
      out.scaleY = rawSY * scale;
    } else if (scale !== 1) {
      out.scaleY = (out.scaleY !== undefined ? out.scaleY : 1.0) * scale;
    }
    return out;
  }

  function withCanvasState(ctx, x, y, rotDeg, alpha, p, drawFn) {
    const S = global.Samurai;
    if (alpha !== undefined && alpha <= 0.001) return;
    ctx.save();
    if (alpha !== undefined && alpha < 1) {
      ctx.globalAlpha *= S.clamp(alpha, 0, 1);
    }
    if (p && p.blendMode && p.blendMode !== 'source-over') {
      ctx.globalCompositeOperation = p.blendMode;
    }
    if (p && p.clip) {
      const cl = p.clip;
      ctx.beginPath();
      if (cl.type === 'circle') {
        ctx.arc(cl.cx !== undefined ? cl.cx : S.W / 2, cl.cy !== undefined ? cl.cy : S.H / 2, cl.r || 300, 0, Math.PI * 2);
      } else if (cl.type === 'polygon' && Array.isArray(cl.points) && cl.points.length >= 3) {
        cl.points.forEach((pt, idx) => (idx === 0 ? ctx.moveTo(pt[0], pt[1]) : ctx.lineTo(pt[0], pt[1])));
        ctx.closePath();
      } else {
        ctx.rect(cl.x || 0, cl.y || 0, cl.w !== undefined ? cl.w : S.W, cl.h !== undefined ? cl.h : S.H);
      }
      ctx.clip();
    }
    if (rotDeg) {
      ctx.translate(x, y);
      ctx.rotate((rotDeg * Math.PI) / 180);
      drawFn(0, 0);
    } else {
      drawFn(x, y);
    }
    ctx.restore();
  }

  function traceDeclarativeShape(c, spec, trSolved) {
    const kind = spec.shape || spec.primitive || 'rect';
    if (!VALID_SHAPES.has(kind)) {
      throw new Error(`Unsupported echo_shapes primitive: "${kind}"`);
    }
    const ox = spec.ox || 0;
    const oy = spec.oy || 0;
    const w = trSolved.w !== undefined ? trSolved.w : (spec.w !== undefined ? spec.w : 280);
    const h = trSolved.h !== undefined ? trSolved.h : (spec.h !== undefined ? spec.h : 280);
    const r = trSolved.r !== undefined ? trSolved.r : (spec.r !== undefined ? spec.r : (spec.radius !== undefined ? spec.radius : 140));

    if (kind === 'path2d') {
      const pathStr = spec.d || spec.pathD;
      if (!pathStr) throw new Error('echo_shapes path2d requires props.d or props.pathD');
      return new Path2D(pathStr);
    }
    if (kind === 'cube3d') return null;

    c.beginPath();
    if (kind === 'rect') {
      c.rect(ox - w / 2, oy - h / 2, w, h);
    } else if (kind === 'roundRect' || kind === 'pill') {
      const rad = kind === 'pill'
        ? (spec.radius !== undefined ? spec.radius : Math.min(w, h) / 2)
        : (spec.radius !== undefined ? spec.radius : 24);
      c.roundRect(ox - w / 2, oy - h / 2, w, h, rad);
    } else if (kind === 'circle' || kind === 'ring') {
      c.arc(ox, oy, Math.max(0.5, r), 0, Math.PI * 2);
    } else if (kind === 'ellipse') {
      const rx = trSolved.rx !== undefined ? trSolved.rx : (spec.rx !== undefined ? spec.rx : w / 2);
      const ry = trSolved.ry !== undefined ? trSolved.ry : (spec.ry !== undefined ? spec.ry : h / 2);
      c.ellipse(ox, oy, Math.max(0.5, rx), Math.max(0.5, ry), 0, 0, Math.PI * 2);
    } else if (kind === 'triangle') {
      if (Array.isArray(spec.points) && spec.points.length >= 3) {
        spec.points.forEach((pt, idx) => (idx === 0 ? c.moveTo(pt[0], pt[1]) : c.lineTo(pt[0], pt[1])));
        c.closePath();
      } else {
        const hw = (spec.w !== undefined ? spec.w : r * 1.8) / 2;
        const hh = (spec.h !== undefined ? spec.h : r * 1.65) / 2;
        c.moveTo(ox, oy - hh);
        c.lineTo(ox + hw, oy + hh);
        c.lineTo(ox - hw, oy + hh);
        c.closePath();
      }
    } else if (kind === 'polygon') {
      if (Array.isArray(spec.points) && spec.points.length >= 3) {
        spec.points.forEach((pt, idx) => (idx === 0 ? c.moveTo(pt[0], pt[1]) : c.lineTo(pt[0], pt[1])));
        c.closePath();
      } else {
        const sides = Math.max(3, Math.round(spec.sides || 6));
        const startAng = ((spec.startDeg !== undefined ? spec.startDeg : -90) * Math.PI) / 180;
        for (let k = 0; k < sides; k++) {
          const ang = startAng + (k / sides) * Math.PI * 2;
          const px = ox + Math.cos(ang) * r;
          const py = oy + Math.sin(ang) * r;
          if (k === 0) c.moveTo(px, py); else c.lineTo(px, py);
        }
        c.closePath();
      }
    } else if (kind === 'starburst') {
      const spikes = Math.max(3, Math.round(spec.spikes || spec.points || 16));
      const outerR = trSolved.outerR !== undefined ? trSolved.outerR : (spec.outerR !== undefined ? spec.outerR : r);
      const innerR = trSolved.innerR !== undefined ? trSolved.innerR : (spec.innerR !== undefined ? spec.innerR : outerR * 0.48);
      const startAng = ((spec.startDeg !== undefined ? spec.startDeg : -90) * Math.PI) / 180;
      for (let k = 0; k < spikes * 2; k++) {
        const rad = k % 2 === 0 ? outerR : innerR;
        const ang = startAng + (k / (spikes * 2)) * Math.PI * 2;
        const px = ox + Math.cos(ang) * rad;
        const py = oy + Math.sin(ang) * rad;
        if (k === 0) c.moveTo(px, py); else c.lineTo(px, py);
      }
      c.closePath();
    } else if (kind === 'line') {
      const x1 = spec.x1 !== undefined ? spec.x1 : -(spec.len || w) / 2;
      const y1 = spec.y1 !== undefined ? spec.y1 : 0;
      const x2 = spec.x2 !== undefined ? spec.x2 : (spec.len || w) / 2;
      const y2 = spec.y2 !== undefined ? spec.y2 : 0;
      c.moveTo(ox + x1, oy + y1);
      c.lineTo(ox + x2, oy + y2);
    }
    return null;
  }

  function paintDeclarativeShape(c, spec, echoIdx, trSolved) {
    const kind = spec.shape || spec.primitive || 'rect';
    if (kind === 'cube3d') {
      const S = global.Samurai;
      const pitch = trSolved.pitch !== undefined ? trSolved.pitch : (spec.pitch || 0);
      const yaw = trSolved.yaw !== undefined ? trSolved.yaw : (spec.yaw || 0);
      const size = trSolved.size !== undefined ? trSolved.size : (spec.size || 480);
      const shSc = trSolved.shadowScale !== undefined ? trSolved.shadowScale : (spec.shadowScale !== undefined ? spec.shadowScale : 1.0);
      S.PBRCube3D.draw(c, spec.ox || 0, spec.oy || 0, pitch, yaw, size, shSc);
      return;
    }
    const isEcho = echoIdx > 0;
    const baseFill = trSolved.fill !== undefined ? trSolved.fill : (trSolved.color !== undefined ? trSolved.color : (spec.fill !== undefined ? spec.fill : spec.color));
    const baseStroke = trSolved.stroke !== undefined ? trSolved.stroke : (spec.stroke !== undefined ? spec.stroke : spec.strokeColor);
    const fill = isEcho && spec.echoFill !== undefined ? spec.echoFill : (kind === 'ring' || kind === 'line' ? null : (baseFill !== undefined ? baseFill : (baseStroke ? null : '#E2261C')));
    const stroke = isEcho && spec.echoStroke !== undefined ? spec.echoStroke : (baseStroke !== undefined ? baseStroke : (kind === 'ring' || kind === 'line' ? (baseFill || '#E2261C') : null));
    const lw = isEcho && spec.echoLineWidth !== undefined
      ? spec.echoLineWidth
      : (trSolved.lineWidth !== undefined ? trSolved.lineWidth : (spec.lineWidth !== undefined ? spec.lineWidth : (spec.strokeWidth !== undefined ? spec.strokeWidth : 4)));

    if (spec.shadowColor && spec.shadowBlur) {
      c.shadowColor = spec.shadowColor;
      c.shadowBlur = spec.shadowBlur;
    }
    if (spec.lineCap) c.lineCap = spec.lineCap;
    if (spec.lineJoin) c.lineJoin = spec.lineJoin;
    if (Array.isArray(spec.lineDash)) c.setLineDash(spec.lineDash);

    const pathObj = traceDeclarativeShape(c, spec, trSolved);
    if (fill && fill !== 'transparent' && fill !== 'none') {
      c.fillStyle = fill;
      if (pathObj) c.fill(pathObj); else c.fill();
    }
    if (stroke && stroke !== 'transparent' && stroke !== 'none') {
      c.strokeStyle = stroke;
      c.lineWidth = lw;
      if (pathObj) c.stroke(pathObj); else c.stroke();
    }
  }

  const CANVAS2D_HANDLERS = {
    panel_bg(ctx, layer, t) {
      const S = global.Samurai;
      const p = layer.props || {};
      const tr = layer.tracks || {};
      const c1 = solveTrack(tr.hex, t, solveTrack(tr.c1, t, p.c1 || p.hex || '#070709'));
      const c2 = solveTrack(tr.glowHex, t, solveTrack(tr.c2, t, p.c2 !== undefined ? p.c2 : (p.glowHex !== undefined ? p.glowHex : null)));
      const dotsMode = solveTrack(tr.dotsMode, t, p.dotsMode || p.dotMode || ((p.opts && p.opts.dots === false) ? 'none' : 'dark'));
      const alpha = solveTrack(tr.alpha, t, solveTrack(tr.opacity, t, p.alpha !== undefined ? p.alpha : 1));
      if (alpha <= 0.001) return;
      ctx.save();
      if (alpha < 1) ctx.globalAlpha *= S.clamp(alpha, 0, 1);
      S.drawPanelBg(ctx, c1, c2, dotsMode, t, p.opts || (p.dots !== undefined ? { dots: p.dots } : {}));
      ctx.restore();
    },

    wide_text(ctx, layer, t) {
      const S = global.Samurai;
      const p = layer.props || {};
      const tr = layer.tracks || {};
      const opts = mergeOpts(p);
      const { x, y, scale, rawSX, rawSY, rot, alpha } = resolveTransform(layer, t, S.W / 2, S.H / 2);
      const color = solveTrack(tr.color, t, opts.color || '#F4F1EA');
      const finalOpts = applyScaleOpt({ ...opts, color }, rawSX, rawSY, scale);
      withCanvasState(ctx, x, y, rot, alpha, p, (dx, dy) => {
        S.drawWideText(ctx, p.text !== undefined ? String(p.text) : '', dx, dy, finalOpts);
      });
    },

    animated_text(ctx, layer, t, fps) {
      const S = global.Samurai;
      const p = layer.props || {};
      const tr = layer.tracks || {};
      const opts = mergeOpts(p);
      const { x, y, scale, rawSX, rawSY, rot, alpha } = resolveTransform(layer, t, S.W / 2, S.H / 2);
      const color = solveTrack(tr.color, t, opts.color || '#F4F1EA');
      const finalOpts = applyScaleOpt({ ...opts, color, f: t * fps }, rawSX, rawSY, scale);
      withCanvasState(ctx, x, y, rot, alpha, p, (dx, dy) => {
        S.drawAnimatedText(ctx, p.text !== undefined ? String(p.text) : '', dx, dy, finalOpts);
      });
    },

    proportional_chars(ctx, layer, t, fps) {
      const S = global.Samurai;
      const p = layer.props || {};
      const tr = layer.tracks || {};
      const opts = mergeOpts(p);
      const { x, y, scale, rawSX, rawSY, rot, alpha } = resolveTransform(layer, t, S.W / 2, S.H / 2);
      const color = solveTrack(tr.color, t, opts.color || '#0A0A0A');
      const letterSpacing = solveTrack(tr.letterSpacing, t, opts.letterSpacing || 0);
      const scaleX = rawSX !== undefined ? rawSX * scale : (opts.scaleX !== undefined ? opts.scaleX * scale : scale);
      const scaleY = rawSY !== undefined ? rawSY * scale : (opts.scaleY !== undefined ? opts.scaleY * scale : 1.0);
      const f = t * fps;
      let perChar = null;
      const ca = opts.charAnim && typeof opts.charAnim === 'object' ? opts.charAnim : null;
      const pcMode = (ca && ca.mode) || opts.perCharMode;
      if (pcMode === 'rise' || pcMode === 'riseStagger' || pcMode === 'expoRise' || pcMode === 'anticipateRise' || pcMode === 'staggerFade' || pcMode === 'dropStretch' || pcMode === 'elasticScale') {
        const startF = (ca && ca.startF !== undefined) ? ca.startF : (opts.startF || 0);
        const stagger = (ca && ca.stagger !== undefined) ? ca.stagger : (opts.stagger !== undefined ? opts.stagger : 1.2);
        const dur = (ca && ca.dur !== undefined) ? ca.dur : (opts.dur !== undefined ? opts.dur : 7);
        const riseDist = (ca && ca.riseDist !== undefined) ? ca.riseDist : ((ca && ca.amp !== undefined) ? ca.amp : (opts.riseDist !== undefined ? opts.riseDist : 120));
        const charEase = pcMode === 'anticipateRise'
          ? { type: 'anticipate', pull: (ca && ca.pull !== undefined) ? ca.pull : (opts.pull !== undefined ? opts.pull : -0.14) }
          : (pcMode === 'elasticScale' ? { type: 'overshoot', s: 1.5 } : ((ca && ca.ease) || opts.charEase || 'expoOut'));
        perChar = (ch, i) => {
          const lp = S.prog(f, startF + i * stagger, startF + i * stagger + dur);
          const ev = S.Anim.evalEase(charEase, lp, 1.0);
          if (pcMode === 'dropStretch') {
            return { dy: S.lerp(-riseDist, 0, ev), sy: scaleY * S.lerp(1.45, 1.0, ev), alpha: S.clamp(lp * 2.5) };
          }
          if (pcMode === 'elasticScale') {
            return { sx: scaleX * S.lerp(0.55, 1.0, ev), sy: scaleY * S.lerp(0.55, 1.0, ev), alpha: S.clamp(lp * 2.5) };
          }
          return {
            dy: pcMode === 'staggerFade' ? 0 : S.lerp(riseDist, 0, ev),
            alpha: S.clamp(lp * 2.5),
            sy: scaleY,
          };
        };
      } else if (pcMode === 'scatterCollapse') {
        const startF = (ca && ca.startF !== undefined) ? ca.startF : (opts.startF || 0);
        const dur = (ca && ca.dur !== undefined) ? ca.dur : (opts.dur !== undefined ? opts.dur : 16);
        const amp = (ca && ca.amp !== undefined) ? ca.amp : (opts.amp || 180);
        const seed = (ca && ca.seed !== undefined) ? ca.seed : (opts.seed || 7);
        perChar = (ch, i) => {
          const lp = S.prog(f, startF, startF + dur);
          const ev = S.easeIn(lp, 2.2);
          return {
            dx: (S.seededRand(seed + i * 5) - 0.5) * amp * ev,
            dy: (S.seededRand(seed + i * 11) - 0.5) * amp * ev,
            rotDeg: (S.seededRand(seed + i * 17) - 0.5) * 45 * ev,
            alpha: 1 - ev,
            sy: scaleY,
          };
        };
      } else if (pcMode === 'wave') {
        const amp = (ca && ca.amp !== undefined) ? ca.amp : (opts.waveAmp !== undefined ? opts.waveAmp : 16);
        const freq = (ca && ca.freq !== undefined) ? ca.freq : (opts.waveFreq !== undefined ? opts.waveFreq : 0.25);
        const phase = (ca && ca.phase !== undefined) ? ca.phase : (opts.wavePhase !== undefined ? opts.wavePhase : 0.8);
        perChar = (ch, i) => ({ dy: Math.sin(f * freq + i * phase) * amp, sy: scaleY });
      } else if (scaleY !== 1.0) {
        perChar = () => ({ sy: scaleY });
      }
      withCanvasState(ctx, x, y, rot, alpha, p, (dx, dy) => {
        S.drawProportionalChars(ctx, p.text !== undefined ? String(p.text) : '', dx, dy, {
          ...opts, color, letterSpacing, scaleX, perChar,
        });
      });
    },

    floor_mask_stagger(ctx, layer, t, fps) {
      const S = global.Samurai;
      const p = layer.props || {};
      const tr = layer.tracks || {};
      const opts = mergeOpts(p);
      const { x, y, scale, rawSX, rot, alpha } = resolveTransform(layer, t, S.W / 2, S.H / 2);
      const color = solveTrack(tr.color, t, opts.color || '#F4F1EA');
      const scaleX = rawSX !== undefined ? rawSX * scale : (opts.scaleX !== undefined ? opts.scaleX * scale : 1.24 * scale);
      withCanvasState(ctx, x, y, rot, alpha, p, (dx, dy) => {
        S.drawFloorMaskStagger(ctx, p.text !== undefined ? String(p.text) : '', dx, dy, {
          ...opts, color, scaleX, f: t * fps,
        });
      });
    },

    fluid_wave_text(ctx, layer, t, fps) {
      const S = global.Samurai;
      const p = layer.props || {};
      const tr = layer.tracks || {};
      const opts = mergeOpts(p);
      const { x, y, scale, rawSX, rot, alpha } = resolveTransform(layer, t, S.W / 2, S.H / 2);
      const waveAmp = solveTrack(tr.waveAmp, t, opts.waveAmp !== undefined ? opts.waveAmp : 14);
      const morphP = solveTrack(tr.morphP, t, solveTrack(tr.progress, t, opts.morphP || 0));
      const color = solveTrack(tr.color, t, opts.color || '#F4F1EA');
      const hotColor = solveTrack(tr.hotColor, t, opts.hotColor || '#E2261C');
      const scaleX = rawSX !== undefined ? rawSX * scale : (opts.scaleX !== undefined ? opts.scaleX * scale : 1.24 * scale);
      withCanvasState(ctx, x, y, rot, alpha, p, (dx, dy) => {
        S.drawFluidWaveText(ctx, p.text !== undefined ? String(p.text) : '', dx, dy, {
          ...opts, waveAmp, morphP, color, hotColor, scaleX, f: t * fps,
        });
      });
    },

    slit_wave_text(ctx, layer, t, fps) {
      const S = global.Samurai;
      const p = layer.props || {};
      const tr = layer.tracks || {};
      const opts = mergeOpts(p);
      const { x, y, scale, rawSX, rawSY, rot, alpha } = resolveTransform(layer, t, S.W / 2, S.H / 2);
      const ampX = solveTrack(tr.ampX, t, opts.ampX !== undefined ? opts.ampX : 28);
      const ampY = solveTrack(tr.ampY, t, opts.ampY !== undefined ? opts.ampY : 0);
      let phase;
      if (tr.phase !== undefined) {
        phase = solveTrack(tr.phase, t, 0);
      } else if (opts.phaseSpeed !== undefined) {
        phase = (t * fps) * opts.phaseSpeed + (opts.phase || 0);
      } else if (tr.progress !== undefined) {
        phase = solveTrack(tr.progress, t, 0) * Math.PI * 2;
      } else {
        phase = opts.phase || 0;
      }
      const color = solveTrack(tr.color, t, opts.color || '#F4F1EA');
      const finalOpts = applyScaleOpt({ ...opts, ampX, ampY, phase, color }, rawSX, rawSY, scale);
      withCanvasState(ctx, x, y, rot, alpha, p, (dx, dy) => {
        S.drawSlitWaveText(ctx, p.text !== undefined ? String(p.text) : '', dx, dy, finalOpts);
      });
    },

    directional_smear_text(ctx, layer, t) {
      const S = global.Samurai;
      const p = layer.props || {};
      const tr = layer.tracks || {};
      const opts = mergeOpts(p);
      const { x, y, scale, rawSX, rawSY, rot, alpha } = resolveTransform(layer, t, S.W / 2, S.H / 2);
      const dxTotal = solveTrack(tr.dxTotal, t, opts.dxTotal !== undefined ? opts.dxTotal : -140);
      const dyTotal = solveTrack(tr.dyTotal, t, opts.dyTotal !== undefined ? opts.dyTotal : 0);
      const alphaMax = solveTrack(tr.alphaMax, t, opts.alphaMax !== undefined ? opts.alphaMax : 0.22);
      const color = solveTrack(tr.color, t, opts.color || '#F4F1EA');
      const smearColor = solveTrack(tr.smearColor, t, opts.smearColor !== undefined ? opts.smearColor : null);
      const finalOpts = applyScaleOpt({ ...opts, dxTotal, dyTotal, alphaMax, color, smearColor }, rawSX, rawSY, scale);
      withCanvasState(ctx, x, y, rot, alpha, p, (dx, dy) => {
        S.drawDirectionalSmearText(ctx, p.text !== undefined ? String(p.text) : '', dx, dy, finalOpts);
      });
    },

    echo_text_trail(ctx, layer, t) {
      const S = global.Samurai;
      const p = layer.props || {};
      const tr = layer.tracks || {};
      const opts = mergeOpts(p);
      const { x, y, scale, rawSX, rawSY, rot, alpha } = resolveTransform(layer, t, S.W / 2, S.H / 2);
      const dxStep = solveTrack(tr.dxStep, t, opts.dxStep !== undefined ? opts.dxStep : -24);
      const dyStep = solveTrack(tr.dyStep, t, opts.dyStep !== undefined ? opts.dyStep : 0);
      const scaleStep = solveTrack(tr.scaleStep, t, opts.scaleStep !== undefined ? opts.scaleStep : 0.04);
      const alphaStart = solveTrack(tr.alphaStart, t, opts.alphaStart !== undefined ? opts.alphaStart : 0.36);
      const color = solveTrack(tr.color, t, opts.color || '#F4F1EA');
      const echoColor = solveTrack(tr.echoColor, t, opts.echoColor !== undefined ? opts.echoColor : null);
      const finalOpts = applyScaleOpt({ ...opts, dxStep, dyStep, scaleStep, alphaStart, color, echoColor }, rawSX, rawSY, scale);
      withCanvasState(ctx, x, y, rot, alpha, p, (dx, dy) => {
        S.drawEchoTextTrail(ctx, p.text !== undefined ? String(p.text) : '', dx, dy, finalOpts);
      });
    },

    echo_text_wall(ctx, layer, t) {
      const S = global.Samurai;
      const p = layer.props || {};
      const tr = layer.tracks || {};
      const opts = mergeOpts(p);
      const alpha = solveTrack(tr.alpha, t, solveTrack(tr.opacity, t, opts.alpha !== undefined ? opts.alpha : 0.085));
      const yStart = solveTrack(tr.yStart, t, opts.yStart !== undefined ? opts.yStart : 90) + solveTrack(tr.offsetY, t, 0);
      const scaleX = solveTrack(layer.transform && layer.transform.scaleX, t, solveTrack(tr.scaleX, t, opts.scaleX !== undefined ? opts.scaleX : 1.08));
      const color = solveTrack(tr.color, t, opts.color || '#09090B');
      if (alpha <= 0.001) return;
      S.drawEchoTextWall(ctx, p.text !== undefined ? String(p.text) : '', {
        ...opts, yStart, color, alpha, scaleX,
      });
    },

    diagonal_slice_text(ctx, layer, t) {
      const S = global.Samurai;
      const p = layer.props || {};
      const tr = layer.tracks || {};
      const opts = mergeOpts(p);
      const { x, y, scale, rawSX, rot, alpha } = resolveTransform(layer, t, S.W / 2, S.H / 2);
      const sliceOffset = solveTrack(
        tr.sliceOffset, t,
        tr.progress !== undefined
          ? solveTrack(tr.progress, t, 0) * (opts.maxOffset !== undefined ? opts.maxOffset : 44)
          : (opts.sliceOffset !== undefined ? opts.sliceOffset : 0)
      );
      const lineWidth = solveTrack(tr.lineWidth, t, opts.lineWidth !== undefined ? opts.lineWidth : 6);
      const showLine = solveTrack(tr.showLine, t, opts.showLine !== undefined ? opts.showLine : false);
      const color = solveTrack(tr.color, t, opts.color || '#09090B');
      const lineColor = solveTrack(tr.lineColor, t, opts.lineColor || '#F4F1EA');
      const scaleX = rawSX !== undefined ? rawSX * scale : (opts.scaleX !== undefined ? opts.scaleX * scale : 1.15 * scale);
      withCanvasState(ctx, x, y, rot, alpha, p, (dx, dy) => {
        S.drawDiagonalSliceText(ctx, p.text !== undefined ? String(p.text) : '', dx, dy, {
          ...opts, color, scaleX, sliceOffset, lineWidth, showLine: !!showLine, lineColor,
        });
      });
    },

    echo_shapes(ctx, layer, t) {
      const S = global.Samurai;
      const p = layer.props || {};
      const tr = layer.tracks || {};
      const opts = mergeOpts(p);
      const trSolved = solveAllTracks(tr, t);
      const { x, y, scale, rawSX, rawSY, rot, alpha } = resolveTransform(layer, t, S.W / 2, S.H / 2);
      if (alpha !== undefined && alpha <= 0.001) return;
      const sx = (rawSX !== undefined ? rawSX : 1) * scale;
      const sy = (rawSY !== undefined ? rawSY : 1) * scale;
      const rotRad = (rot * Math.PI) / 180;
      const layersCount = trSolved.layers !== undefined ? Math.max(0, Math.round(trSolved.layers)) : (opts.layers !== undefined ? Math.max(0, Math.round(opts.layers)) : 5);
      const scaleStep = trSolved.scaleStep !== undefined ? trSolved.scaleStep : (opts.scaleStep !== undefined ? opts.scaleStep : 0.08);
      const rotStepDeg = trSolved.rotStepDeg !== undefined ? trSolved.rotStepDeg : (opts.rotStepDeg !== undefined ? opts.rotStepDeg : 4.5);
      const alphaStart = trSolved.alphaStart !== undefined ? trSolved.alphaStart : (opts.alphaStart !== undefined ? opts.alphaStart : 0.42);
      const alphaEnd = trSolved.alphaEnd !== undefined ? trSolved.alphaEnd : (opts.alphaEnd !== undefined ? opts.alphaEnd : 0.06);
      const mode = opts.mode || 'screen';
      const shapesList = Array.isArray(opts.shapes) && opts.shapes.length > 0 ? opts.shapes : [opts];

      ctx.save();
      if (alpha !== undefined && alpha < 1) ctx.globalAlpha *= S.clamp(alpha, 0, 1);
      S.drawEchoShapes(ctx, (c, i) => {
        c.save();
        if (rotRad !== 0) c.rotate(rotRad);
        if (sx !== 1 || sy !== 1) c.scale(sx, sy);
        for (const sh of shapesList) {
          c.save();
          paintDeclarativeShape(c, sh, i, trSolved);
          c.restore();
        }
        c.restore();
      }, { cx: x, cy: y, layers: layersCount, scaleStep, rotStepDeg, alphaStart, alphaEnd, mode });
      ctx.restore();
    },

    embers(ctx, layer, t) {
      const S = global.Samurai;
      const p = layer.props || {};
      const tr = layer.tracks || {};
      const opts = mergeOpts(p);
      const { x, y } = resolveTransform(layer, t, S.W / 2, S.H / 2);
      const alpha = solveTrack(tr.alpha, t, solveTrack(tr.opacity, t, opts.alpha !== undefined ? opts.alpha : 0.4));
      const color = solveTrack(tr.color, t, opts.color || '#FF5A2E');
      const count = opts.count !== undefined ? opts.count : 20;
      const rx = opts.rx !== undefined ? opts.rx : (opts.sx !== undefined ? opts.sx : 1600);
      const ry = opts.ry !== undefined ? opts.ry : (opts.sy !== undefined ? opts.sy : 900);
      if (alpha <= 0.001) return;
      S.drawEmbers(ctx, t, count, x, y, rx, ry, color, alpha);
    },

    center_flare(ctx, layer, t, fps) {
      const S = global.Samurai;
      const p = layer.props || {};
      const tr = layer.tracks || {};
      const opts = mergeOpts(p);
      const { x, y } = resolveTransform(layer, t, S.W / 2, S.H / 2);
      if (opts.mode === 'impact_hit') {
        const hitF = opts.hitF !== undefined ? opts.hitF : 0;
        S.drawImpactHit(ctx, t * fps, hitF, {
          cx: x, cy: y,
          color: solveTrack(tr.color, t, opts.color || '#FF4D2E'),
          maxR: solveTrack(tr.maxR, t, opts.maxR !== undefined ? opts.maxR : 520),
          dur: opts.dur !== undefined ? opts.dur : 6,
        });
        return;
      }
      const r = solveTrack(tr.radius, t, opts.radius !== undefined ? opts.radius : 42);
      const alpha = solveTrack(tr.alpha, t, solveTrack(tr.opacity, t, opts.alpha !== undefined ? opts.alpha : 0.9));
      const rays = opts.rays !== undefined ? opts.rays : (opts.spikes !== undefined ? opts.spikes : 0);
      const rot = solveTrack(tr.rot, t, solveTrack(layer.transform && layer.transform.rotZ, t, opts.rot || 0));
      if (alpha <= 0.001) return;
      S.drawCenterFlare(ctx, x, y, r, alpha, rays, rot);
    },

    anamorphic_flare(ctx, layer, t) {
      const S = global.Samurai;
      const p = layer.props || {};
      const tr = layer.tracks || {};
      const opts = mergeOpts(p);
      const { x, y } = resolveTransform(layer, t, S.W / 2, S.H * 0.52);
      const w = solveTrack(tr.width, t, opts.width !== undefined ? opts.width : 1850);
      const alpha = solveTrack(tr.alpha, t, solveTrack(tr.opacity, t, solveTrack(tr.intensity, t, opts.alpha !== undefined ? opts.alpha : 0.88)));
      const color = solveTrack(tr.color, t, opts.color || '#E2261C');
      if (alpha <= 0.001) return;
      S.drawAnamorphicFlare(ctx, x, y, w, alpha, color);
    },

    ink_burst(ctx, layer, t) {
      const S = global.Samurai;
      const p = layer.props || {};
      const tr = layer.tracks || {};
      const opts = mergeOpts(p);
      const { x, y } = resolveTransform(layer, t, S.W / 2, S.H / 2);
      const alpha = solveTrack(tr.alpha, t, solveTrack(tr.opacity, t, opts.alpha !== undefined ? opts.alpha : 1));
      const innerR = solveTrack(tr.innerR, t, opts.innerR !== undefined ? opts.innerR : 170);
      const outerR = solveTrack(tr.outerR, t, opts.outerR !== undefined ? opts.outerR : 440);
      const rot = solveTrack(tr.rot, t, solveTrack(layer.transform && layer.transform.rotZ, t, opts.rot || 0));
      const color = solveTrack(tr.color, t, opts.color || '#09090B');
      if (alpha <= 0.001) return;
      ctx.save();
      if (alpha < 1) ctx.globalAlpha *= S.clamp(alpha, 0, 1);
      S.drawInkBurst(ctx, x, y, {
        rays: opts.rays !== undefined ? opts.rays : 28,
        innerR, outerR, color,
        seed: opts.seed !== undefined ? opts.seed : 11,
        rot,
      });
      ctx.restore();
    },

    radial_burst(ctx, layer, t) {
      const S = global.Samurai;
      const p = layer.props || {};
      const tr = layer.tracks || {};
      const opts = mergeOpts(p);
      const { x, y } = resolveTransform(layer, t, S.W / 2, S.H / 2);
      const lines = opts.lines !== undefined ? opts.lines : (opts.count !== undefined ? opts.count : 52);
      const color = solveTrack(tr.color, t, opts.color || 'rgba(0,0,0,0.2)');
      const innerR = solveTrack(tr.innerR, t, opts.innerR !== undefined ? opts.innerR : 140);
      const outerR = solveTrack(tr.outerR, t, opts.outerR !== undefined ? opts.outerR : 980);
      const alpha = solveTrack(tr.alpha, t, solveTrack(tr.opacity, t, opts.alpha !== undefined ? opts.alpha : 1));
      const rot = solveTrack(tr.rot, t, solveTrack(layer.transform && layer.transform.rotZ, t, opts.rot || 0));
      if (alpha <= 0.001) return;
      ctx.save();
      if (alpha < 1) ctx.globalAlpha *= S.clamp(alpha, 0, 1);
      if (rot !== 0) {
        ctx.translate(x, y);
        ctx.rotate(rot);
        S.drawRadialBurst(ctx, 0, 0, lines, color, innerR, outerR);
      } else {
        S.drawRadialBurst(ctx, x, y, lines, color, innerR, outerR);
      }
      ctx.restore();
    },

    brand_logo(ctx, layer, t, fps) {
      const S = global.Samurai;
      const p = layer.props || {};
      const lockupName = p.lockup;
      const registry = global.SamuraiBrandLockups;
      const fn = (registry && lockupName && typeof registry[lockupName] === 'function')
        ? registry[lockupName]
        : null;
      if (!fn) {
        throw new Error(`brand_logo lockup "${lockupName}" not found in window.SamuraiBrandLockups (inject workspace lockups via --brand-script)`);
      }
      const trSolved = solveAllTracks(layer.tracks, t);
      const { x, y, scale, rawSX, rawSY, rot, alpha } = resolveTransform(layer, t, S.W / 2, S.H / 2);
      const effAlpha = alpha !== undefined ? alpha : 1;
      if (effAlpha <= 0.001) return;
      const scaleX = (rawSX !== undefined ? rawSX : (p.scaleX !== undefined ? p.scaleX : 1)) * scale;
      const scaleY = (rawSY !== undefined ? rawSY : (p.scaleY !== undefined ? p.scaleY : 1)) * scale;
      ctx.save();
      if (!p.manualAlpha && effAlpha < 1) {
        ctx.globalAlpha *= S.clamp(effAlpha, 0, 1);
      }
      fn(ctx, {
        ...p,
        ...(p.opts || {}),
        ...trSolved,
        x, y, cx: x, cy: y,
        scaleX, scaleY,
        rot, rotDeg: rot,
        alpha: effAlpha,
        t, f: t * fps, fps, layer,
      });
      ctx.restore();
    },

    framed_media(ctx, layer, t) {
      const S = global.Samurai;
      const p = layer.props || {};
      const tr = layer.tracks || {};
      const opts = mergeOpts(p);
      const { x, y, rot, alpha } = resolveTransform(layer, t, S.W / 2 - 320, S.H / 2 - 180);
      const w = solveTrack(tr.w, t, opts.w !== undefined ? opts.w : 640);
      const h = solveTrack(tr.h, t, opts.h !== undefined ? opts.h : 360);
      const radius = opts.radius !== undefined ? opts.radius : 16;
      const border = solveTrack(tr.border, t, opts.border || '#444');
      const registry = global.SamuraiMediaRegistry || {};
      const asset = opts.assetId ? registry[opts.assetId] : null;
      if (opts.assetId && !asset && !opts.bg) {
        throw new Error(`framed_media asset "${opts.assetId}" not bound in window.SamuraiMediaRegistry`);
      }
      if (alpha !== undefined && alpha <= 0.001) return;
      ctx.save();
      if (alpha !== undefined && alpha < 1) ctx.globalAlpha *= S.clamp(alpha, 0, 1);
      if (!asset && opts.bg) {
        ctx.save();
        ctx.translate(x + w / 2, y + h / 2);
        if (rot) ctx.rotate((rot * Math.PI) / 180);
        ctx.fillStyle = opts.bg;
        ctx.beginPath();
        ctx.roundRect(-w / 2, -h / 2, w, h, radius);
        ctx.fill();
        ctx.restore();
      }
      S.drawFramedMediaInsert(ctx, asset || null, x, y, w, h, { radius, border, rotDeg: rot });
      ctx.restore();
    },
  };

  function collectTimelineConfig(spec) {
    const transitions = spec.transitions || [];
    const hmWindows = [];
    const cutsSet = new Set();
    let hmSamples = 12;
    let hmAngle = 280;
    let opticalFinish = true;
    let sawHmSamples = false;
    let sawHmAngle = false;

    for (const sc of spec.scenes || []) {
      cutsSet.add(sc.start_frame);
    }
    for (const tr of transitions) {
      const tp = tr.params || {};
      if (!tp.no_cut && typeof tr.at_frame === 'number') {
        cutsSet.add(tr.at_frame);
      }
      if (Array.isArray(tp.scene_cuts)) {
        for (const c of tp.scene_cuts) cutsSet.add(c);
      }
      if (Array.isArray(tp.high_motion_windows)) {
        for (const win of tp.high_motion_windows) {
          if (Array.isArray(win) && win.length >= 2) hmWindows.push(win);
        }
      }
      if (!sawHmSamples && typeof tp.high_motion_samples === 'number') {
        hmSamples = tp.high_motion_samples;
        sawHmSamples = true;
      }
      if (!sawHmAngle && typeof tp.high_motion_angle === 'number') {
        hmAngle = tp.high_motion_angle;
        sawHmAngle = true;
      }
      if (tp.optical_finish === false) {
        opticalFinish = false;
      }
    }
    const sceneCuts = Array.from(cutsSet).sort((a, b) => a - b);
    return { hmWindows, hmSamples, hmAngle, sceneCuts, opticalFinish };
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

  function findSceneTransition(transitions, sceneId) {
    if (!transitions || !sceneId) return null;
    for (const tr of transitions) {
      if (tr.params && tr.params.scene_id === sceneId) return tr;
    }
    for (const tr of transitions) {
      if (tr.to_scene === sceneId && tr.params && (tr.params.whip || tr.params.drift_zoom !== undefined || tr.params.drift_start !== undefined)) {
        return tr;
      }
    }
    return null;
  }

  function createSpecRunner(canvas, spec) {
    const S = global.Samurai;
    if (!spec || !spec.meta || spec.meta.renderer !== 'canvas2d') {
      throw new Error(`SpecRunner requires meta.renderer === "canvas2d", got "${spec && spec.meta && spec.meta.renderer}"`);
    }
    const allowed = new Set(S.LAYER_REGISTRY_TYPES.canvas2d);
    for (const layer of spec.layers) {
      if (!allowed.has(layer.type) || !CANVAS2D_HANDLERS[layer.type]) {
        throw new Error(`Unsupported canvas2d layer type: "${layer.type}" (no silent fallback)`);
      }
      if (layer.type === 'echo_shapes' && layer.props) {
        const list = Array.isArray(layer.props.shapes) ? layer.props.shapes : [layer.props];
        for (const sh of list) {
          const kind = sh.shape || sh.primitive || 'rect';
          if (!VALID_SHAPES.has(kind)) {
            throw new Error(`Unsupported echo_shapes primitive: "${kind}" in layer "${layer.id}"`);
          }
        }
      }
    }

    const fps = spec.meta.fps || 30;
    const shutterSamples = spec.meta.shutter_samples || 4;
    const shutterAngle = spec.meta.shutter_angle !== undefined ? spec.meta.shutter_angle : 180;
    const { hmWindows, hmSamples, hmAngle, sceneCuts, opticalFinish } = collectTimelineConfig(spec);
    const scenesSorted = [...spec.scenes].sort((a, b) => a.start_frame - b.start_frame);
    const layersSorted = [...spec.layers].sort((a, b) => (a.z || 0) - (b.z || 0));
    const transitions = spec.transitions || [];
    const flashTransitions = transitions.filter((tr) => tr.type === 'flash_cut');

    return S.createRenderer(canvas, (ctx, tk) => {
      const f = tk * fps;
      const activeScene = findActiveScene(scenesSorted, f);
      const activeLayers = layersSorted.filter((ly) => {
        if (ly.scene_id && activeScene && ly.scene_id !== activeScene.id) return false;
        const vis = solveTrack(ly.tracks && ly.tracks.visible, tk, 1);
        return typeof vis === 'boolean' ? vis : vis >= 0.5;
      });

      // 1. Pre-camera layers (panel_bg or props.in_camera === false)
      for (const ly of activeLayers) {
        if (ly.props && ly.props.post_camera === true) continue;
        if (ly.type === 'panel_bg' || (ly.props && ly.props.in_camera === false)) {
          CANVAS2D_HANDLERS[ly.type](ctx, ly, tk, fps);
        }
      }

      // 2. Camera + per-scene whip transition block
      ctx.save();
      const cam = spec.camera || {};
      const camZoom = solveTrack(cam.zoom, tk, 1.0);
      const camX = solveTrack(cam.position && cam.position.x, tk, 0);
      const camY = solveTrack(cam.position && cam.position.y, tk, 0);
      const camRot = solveTrack(cam.rotZ, tk, 0);
      const camTr = findSceneTransition(transitions, activeScene && activeScene.id);
      const tp = (camTr && camTr.params) || {};
      const driftStart = tp.drift_start !== undefined ? tp.drift_start : activeScene.start_frame;
      const driftEnd = tp.drift_end !== undefined ? tp.drift_end : activeScene.end_frame;
      const driftZoom = tp.drift_zoom !== undefined ? tp.drift_zoom : 0.045;
      const camOff = Array.isArray(tp.camera_offset) ? tp.camera_offset : [0, 0];
      const zoomMult = tp.camera_zoom_mult !== undefined ? tp.camera_zoom_mult : 1.0;
      const rotOff = tp.camera_rot_offset !== undefined ? tp.camera_rot_offset : 0;

      S.applyCamera(ctx, {
        x: camX + (camOff[0] || 0),
        y: camY + (camOff[1] || 0),
        zoom: camZoom * zoomMult,
        rotDeg: camRot + rotOff,
        driftT: S.prog(f, driftStart, driftEnd),
        driftZoom,
        t: tp.disable_wiggle ? 0 : tk,
      });

      if (tp.whip) {
        S.applyWhipTransition(ctx, { ...tp.whip, f });
      }

      for (const ly of activeLayers) {
        if (ly.type === 'panel_bg' || (ly.props && (ly.props.in_camera === false || ly.props.post_camera === true))) continue;
        CANVAS2D_HANDLERS[ly.type](ctx, ly, tk, fps);
      }
      ctx.restore();

      // 3. Flash-cut transitions (if declared)
      for (const fl of flashTransitions) {
        const fp = fl.params || {};
        const dur = fp.duration_frames || 2;
        if (f >= fl.at_frame && f < fl.at_frame + dur) {
          const u = S.clamp((f - fl.at_frame) / dur);
          ctx.save();
          ctx.globalAlpha *= (fp.alpha !== undefined ? fp.alpha : 0.9) * (1 - u);
          ctx.fillStyle = fp.color || '#F4F1EA';
          ctx.fillRect(0, 0, S.W, S.H);
          ctx.restore();
        }
      }

      // 4. Post-camera foreground overlays (props.post_camera === true)
      for (const ly of activeLayers) {
        if (ly.props && ly.props.post_camera === true) {
          CANVAS2D_HANDLERS[ly.type](ctx, ly, tk, fps);
        }
      }
    }, {
      fps,
      shutterSamples,
      shutterAngle,
      highMotionSamples: hmSamples,
      highMotionAngle: hmAngle,
      sceneCuts,
      isHighMotionFn: (tk) => {
        const ff = tk * fps;
        return hmWindows.some(([a, b]) => ff >= a && ff <= b);
      },
      opticalFinish,
    });
  }

  global.SamuraiSpecRunner = { createSpecRunner, CANVAS2D_HANDLERS };
})(window);
