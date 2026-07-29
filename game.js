/* Parry Tempo — game.js
 * A self-contained, guaranteed-playable timing-DUEL fighter Cartridge (genome: parry-tempo),
 * abstracted from classic C64-era timing-duel fighters (see genome.json's source_inspiration
 * for review-only provenance — never named here). NEW GENRE for the catalog: the
 * "Stance-timing duel" archetype (memory/playbooks/leverage-map.md — pilot alongside
 * parry-break). Two wholly abstract chunky-pixel duelists (cyan-you vs magenta-rival, no
 * named roster, no likeness) trade blows in a single 1v1 lane. The RIVAL periodically
 * telegraphs a stance-TELL a beat before committing to one of three attacks — STRIKE,
 * SWEEP, or GUARD-BREAK — and each tell has exactly one MATCHING counter: PARRY the
 * strike, KICK-intercept the sweep, or RETREAT out of the guard-break's range. Land the
 * match and a free COUNTER WINDOW opens (guaranteed bonus hit); guess wrong, guess late,
 * or stay mid-swing when the tell resolves and you eat a FULL, unguarded hit — the "read,
 * don't mash" skill test the genome calls for. A stamina bar funds your passive guard
 * against STRIKE/GUARD-BREAK (SWEEP always bypasses it); stamina hits zero and you (or the
 * rival) STAGGER into a brief guard-break window that only a THROW can punish for a big
 * finisher. Best-of-5 rounds per rival; win the match and the tempo escalates into a
 * tougher rival (faster tells, more feints, sharper reads) with a rotating dojo backdrop.
 *
 * VISUAL PIPELINE (leverage-map: C64 console generation, cr-retro-visual-gen-0006): every
 * frame is drawn into a window.OCTAGO_RETRO low-res chunky buffer, ordered-dither quantized
 * against the "c64" palette, then nearest-neighbor blit up to the real canvas. The dojo
 * sky/floor are painted with real gradient + noise TONAL VARIATION (not a flat single-hex
 * fill) so the dither actually speckles instead of reading flat (leverage-map gotcha). The
 * duelists are procedural sprite-atlas cel-shaded blocks (outline + base + shadow + rim-
 * light bands via OCTAGO_RETRO.palette.shade) — genuine multi-shade reads, not flat fills.
 * SKILL-CRITICAL reads (the tell icon + its matching-input hint, the tell countdown ring,
 * the player's own parry-pose flash, and both fighters' stagger state) are drawn CRISP on
 * the REAL canvas AFTER the dither/blit pass — the exact fix a prior C64 build (sweep-vault)
 * needed after its vision-cone got camouflaged into the floor's own dither speckle. A SID
 * 3-voice preset drives the chiptune hit/parry/stagger stings. retro-visual.js is 100%
 * ADDITIVE — every call is guarded; a flat-fill fallback keeps the cabinet playable even if
 * it fails to load (never depended on for the core loop).
 *
 * INPUT LATCH (the mandatory hardening for a fighting game): strike/kick/parry/throw are
 * ONE-SHOT edges captured once per requestAnimationFrame in readInput(), but gameplay only
 * advances inside the fixed-timestep `while (S.acc >= STEP_MS)` substep loop. On a
 * high-refresh display most rAF frames run ZERO substeps (dt < STEP_MS), so a raw per-frame
 * edge captured-then-discarded before any substep consumes it would silently drop ~50% of
 * strikes/parries (the exact hull-skim FLIP regression this house already paid for once).
 * Fix: readInput() OR-latches each edge into a sticky `pending*` flag that survives across
 * rAF frames; ONLY the substep loop (the real consumer) transfers pending->input and clears
 * it, one substep at a time, so a single press yields exactly one action however many
 * substeps a frame runs, and no press is ever silently eaten. deck.frameEnd() runs at the
 * end of readInput(), AFTER the edge has already been captured into the local `out` (never
 * before a read, per the other deck-lifecycle gotcha).
 *
 * SCOPE NOTE (honest, not silent): the genome also names a local-2P duel mode. This build
 * ships the vs-AI ladder only, per this build's explicit brief — a second local input
 * device is a distinct feature with its own UI/onboarding surface, not a hidden gap.
 *
 * INTEGRATES the shared Octagonal engine/beacon + engine/arcade-controls.js deck + the
 * shared engine/retro-visual.js (canonical-origin load), but NEVER depends on any of them
 * for the core loop. Beacon telemetry (canonical 17-event vocab incl. live "error"
 * reporting), flags.json monetization slots, SEO/OG share deep-link, "Made with Octagonal"
 * backlink. No build step; classic script.
 */
(function () {
  "use strict";

  /* ---- Cartridge integration (all guarded — missing engine = no-op, never a crash) ---- */
  var SLUG = "parry-tempo";
  var Beacon = (window.OCTAGO_BEACON && typeof window.OCTAGO_BEACON.emit === "function")
    ? window.OCTAGO_BEACON : { emit: function () {} };
  var Meta = (window.OCTAGO && window.OCTAGO.meta) || null;
  var VARIANT = "A";
  if (window.OCTAGO_BEACON && window.OCTAGO_BEACON.init) {
    window.OCTAGO_BEACON.init({ collector: window.OCTAGO_COLLECTOR || "", key: window.OCTAGO_KEY || "octgnl_pub_live", entity: "slug", slug: SLUG });
  }
  function emit(event, value, unit, dims) {
    try {
      Beacon.emit(event, {
        entity: SLUG, value: value == null ? 1 : value, unit: unit || "count",
        dims: Object.assign({ variant: VARIANT, slug: SLUG }, dims || {})
      });
    } catch (e) {}
  }

  /* ---- live error telemetry (the template pattern for every game) ---------------------- */
  var _errCount = 0, _lastErr = null;
  function emitError(msg, src) {
    _errCount++;
    _lastErr = { msg: String(msg == null ? "" : msg), src: String(src == null ? "" : src) };
    try { emit("error", 1, "count", { msg: _lastErr.msg.slice(0, 120), src: _lastErr.src.slice(0, 60) }); } catch (e) {}
  }
  addEventListener("error", function (e) {
    try { emitError((e && e.message) || "error", ((e && e.filename) || "") + ":" + ((e && e.lineno) || 0)); } catch (_) {}
  });
  addEventListener("unhandledrejection", function (e) {
    try { var r = e && e.reason; emitError((r && r.message) || String(r || "rejection"), "promise"); } catch (_) {}
  });

  function tokens(n) {
    try { if (Meta && Meta.addTokens) { Meta.addTokens(n); return; } } catch (e) {}
    try {
      var t = (+(localStorage.getItem("oct.parrytempo.tok") || 0)) + (n | 0);
      if (t < 0) t = 0;
      localStorage.setItem("oct.parrytempo.tok", t);
    } catch (e) {}
  }
  function getTokens() {
    try { if (Meta && Meta.profile) return Meta.profile().tokens | 0; } catch (e) {}
    try { return +(localStorage.getItem("oct.parrytempo.tok") || 0) | 0; } catch (e) {}
    return 0;
  }
  function xp(n) {
    try {
      if (Meta && Meta.awardXp) { Meta.awardXp(n); return; }
      if (Meta && Meta.addXP) { Meta.addXP(n); return; }
    } catch (e) {}
    emit("xp_earn", n, "count");
  }

  var reduce = false;
  try { reduce = matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) {}

  /* ---- shared retro-visual module (additive; canonical origin) ------------------------- */
  var RV = window.OCTAGO_RETRO || null;

  var HOUSE = (RV && RV.palette && RV.palette.house) || {
    void: "#0b0420", bg1: "#1a0938", ink: "#f5e6ff", dim: "#6a4b8a",
    cyan: "#31e0ff", magenta: "#ff2fb9", crimson: "#ff2a6d", gold: "#ffcc33", violet: "#b967ff"
  };
  function localShade(hex, t) {
    try {
      var h = String(hex).replace("#", "");
      if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
      var n = parseInt(h, 16), r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
      var amt = Math.round((t || 0) * 130);
      r = Math.max(0, Math.min(255, r + amt)); g = Math.max(0, Math.min(255, g + amt)); b = Math.max(0, Math.min(255, b + amt));
      function h2(v) { var s = v.toString(16); return s.length < 2 ? "0" + s : s; }
      return "#" + h2(r) + h2(g) + h2(b);
    } catch (e) { return hex; }
  }
  function shade(hex, t) { try { if (RV && RV.palette && RV.palette.shade) return RV.palette.shade(hex, t); } catch (e) {} return localShade(hex, t); }

  /* ---- procedural chiptune SFX (juice_pack: counter-clack) — SID 3-voice preset when
   * retro-visual.js is present, raw WebAudio oscillators otherwise (never depends on it) */
  var Sound = (function () {
    var ctx = null, master = null, sid = null, muted = false;
    try { muted = localStorage.getItem("oct.parrytempo.muted") === "1"; } catch (e) {}
    var VOL = 0.5;
    function ensure() {
      if (ctx) return ctx;
      try {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        ctx = new AC();
        master = ctx.createGain(); master.gain.value = muted ? 0 : VOL; master.connect(ctx.destination);
        if (RV && RV.audio && RV.audio.sid3) { try { sid = RV.audio.sid3(ctx, master); } catch (e) { sid = null; } }
      } catch (e) { ctx = null; }
      return ctx;
    }
    function unlock() { var c = ensure(); if (c && c.state === "suspended") { try { c.resume(); } catch (e) {} } }
    function rawTone(f0, f1, dur, gain, type) {
      var c = ensure(); if (!c) return;
      var t0 = c.currentTime, d = dur || 0.12;
      var osc = c.createOscillator(), g = c.createGain();
      osc.type = type || "square"; osc.frequency.setValueAtTime(f0, t0);
      if (f1 != null) { try { osc.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t0 + d); } catch (e) {} }
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(gain == null ? 0.26 : gain, t0 + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + d);
      osc.connect(g); g.connect(master); osc.start(t0); osc.stop(t0 + d + 0.02);
    }
    function rawNoise(dur, gain) {
      var c = ensure(); if (!c) return;
      var t0 = c.currentTime, n = Math.max(1, Math.floor(c.sampleRate * (dur || 0.2)));
      var buf = c.createBuffer(1, n, c.sampleRate), data = buf.getChannelData(0);
      for (var i = 0; i < n; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / n);
      var src = c.createBufferSource(); src.buffer = buf;
      var g = c.createGain(); g.gain.value = gain == null ? 0.22 : gain;
      src.connect(g); g.connect(master); src.start(t0);
    }
    function arp(freqs, type, step) {
      for (var i = 0; i < freqs.length; i++) {
        (function (fr, d) {
          setTimeout(function () {
            if (muted) return;
            if (sid && sid[type]) sid[type](fr, step * 1.5, { gain: 0.24 });
            else rawTone(fr, fr, step * 1.5, 0.22, type === "square" ? "square" : "triangle");
          }, d * 1000);
        })(freqs[i], step * i);
      }
    }
    var SFX = {
      strike:     function () { if (muted) return; if (sid) sid.square(520, 0.07, { gain: 0.26 }); else rawTone(520, 340, 0.07, 0.22, "square"); },
      kick:       function () { if (muted) return; if (sid) sid.triangle(300, 0.1, { gain: 0.3 }); else rawTone(300, 180, 0.1, 0.26, "triangle"); },
      guardChip:  function () { if (muted) return; if (sid) sid.square(240, 0.06, { gain: 0.18 }); else rawTone(240, 190, 0.06, 0.16, "square"); },
      fullHit:    function () { if (muted) return; if (sid) sid.filterSweep("sawtooth", 200, 0.18, 1400, 140, { gain: 0.3 }); else rawTone(200, 110, 0.18, 0.26, "sawtooth"); },
      parryGood:  function () { if (muted) return; arp([880, 1318], "square", 0.05); },
      parryWhiff: function () { if (muted) return; if (sid) sid.noise(0.12, { gain: 0.16 }); else rawNoise(0.12, 0.14); },
      dodgeGood:  function () { if (muted) return; if (sid) sid.triangle(660, 0.1, { gain: 0.24 }); else rawTone(660, 900, 0.1, 0.2, "triangle"); },
      staggerIn:  function () { if (muted) return; if (sid) sid.filterSweep("square", 420, 0.3, 2400, 90, { gain: 0.28 }); else rawTone(420, 90, 0.3, 0.24, "square"); },
      throwHit:   function () { if (muted) return; arp([220, 330, 500, 760], "triangle", 0.06); },
      throwWhiff: function () { if (muted) return; if (sid) sid.noise(0.14, { gain: 0.14 }); else rawNoise(0.14, 0.12); },
      tellCue:    function () { if (muted) return; if (sid) sid.square(900, 0.03, { gain: 0.1 }); else rawTone(900, 900, 0.03, 0.09, "square"); },
      roundWin:   function () { if (muted) return; arp([523, 659, 784, 1046], "triangle", 0.08); },
      roundLose:  function () { if (muted) return; arp([392, 330, 262], "square", 0.12); },
      matchWin:   function () { if (muted) return; arp([523, 659, 784, 1046, 1318], "triangle", 0.075); },
      over:       function () { if (muted) return; arp([440, 349, 262, 175], "square", 0.15); },
      life:       function () { if (muted) return; arp([784, 1046, 1318], "triangle", 0.07); }
    };
    return {
      unlock: unlock,
      play: function (name) { try { if (SFX[name]) SFX[name](); } catch (e) {} },
      isMuted: function () { return muted; },
      state: function () { return ctx ? ctx.state : "none"; },
      toggle: function () {
        muted = !muted;
        try { localStorage.setItem("oct.parrytempo.muted", muted ? "1" : "0"); } catch (e) {}
        if (master) master.gain.value = muted ? 0 : VOL;
        if (!muted) unlock();
        return muted;
      }
    };
  })();

  /* ---- canvas / chunky-pixel buffer (the C64 pipeline: draw low-res -> dither/quantize
   * against the "c64" palette -> nearest-neighbor blit up) ------------------------------- */
  var cvs = document.getElementById("game"), ctx = cvs.getContext("2d");
  var REAL_W = cvs.width, REAL_H = cvs.height;     // 480 x 600 (visible canvas)
  var SCALE = 3;                                    // chunky-pixel factor
  var VIEW_W = Math.round(REAL_W / SCALE), VIEW_H = Math.round(REAL_H / SCALE); // 160 x 200

  function makeFallbackChunky(w, h, scale) {
    var lw = Math.max(1, Math.round(w / scale)), lh = Math.max(1, Math.round(h / scale));
    var c = document.createElement("canvas"); c.width = lw; c.height = lh;
    var cx = c.getContext("2d"); if ("imageSmoothingEnabled" in cx) cx.imageSmoothingEnabled = false;
    return {
      canvas: c, ctx: cx, width: lw, height: lh, scale: scale,
      clear: function (color) { if (color) { cx.fillStyle = color; cx.fillRect(0, 0, lw, lh); } else cx.clearRect(0, 0, lw, lh); },
      blit: function (destCtx, dx, dy, dw, dh) {
        var prev = destCtx.imageSmoothingEnabled; destCtx.imageSmoothingEnabled = false;
        destCtx.drawImage(c, 0, 0, lw, lh, dx || 0, dy || 0, dw == null ? w : dw, dh == null ? h : dh);
        destCtx.imageSmoothingEnabled = prev;
      }
    };
  }
  var buf = RV ? RV.pixel.createChunkyBuffer(REAL_W, REAL_H, SCALE) : makeFallbackChunky(REAL_W, REAL_H, SCALE);

  /* ---- fighter sprite-atlas: abstract cel-shaded chunky-pixel duelists (procedural
   * shape-ops, ZERO bitmaps, wholly abstract — no named roster/likeness). ONE shared body
   * plan (cyan-you vs magenta-rival, differentiated purely by colour per the genome's
   * art_direction), mirrored via the atlas's own `flip` param for the rival (who always
   * faces left toward the player). block()/blob()/wedge() author real cel-shaded bands
   * (outline + base + shadow + rim-light) via OCTAGO_RETRO.palette.shade so every part
   * reads as genuine shaded chunky-pixel art, not a flat vector fill. ------------------- */
  var SHADE_OUTLINE = -0.8, SHADE_SHADOW = -0.32, SHADE_LIGHT = 0.3, SHADE_SPEC = 0.55;
  function R_(x, y, w, h, c) { return { op: "rect", x: x, y: y, w: w, h: h, c: c }; }
  function C_(x, y, r, c) { return { op: "circle", x: x, y: y, r: r, c: c }; }
  function P_(pts, c) { return { op: "poly", pts: pts, c: c }; }
  function block(x, y, w, h, baseHex, opts) {
    opts = opts || {};
    var ops = [];
    if (opts.outline !== false) ops.push(R_(x - 1, y - 1, w + 2, h + 2, shade(baseHex, SHADE_OUTLINE)));
    ops.push(R_(x, y, w, h, baseHex));
    if (opts.shadow !== false) {
      var sh = h * (opts.shadowFrac == null ? 0.4 : opts.shadowFrac);
      ops.push(R_(x, y + h - sh, w, sh, shade(baseHex, SHADE_SHADOW)));
    }
    if (opts.light !== false) {
      var lw = w * (opts.lightFracW == null ? 0.55 : opts.lightFracW);
      var lh = h * (opts.lightFracH == null ? 0.32 : opts.lightFracH);
      ops.push(R_(x, y, lw, lh, shade(baseHex, SHADE_LIGHT)));
    }
    return ops;
  }
  function blob(cx, cy, r, baseHex, opts) {
    opts = opts || {};
    var ops = [C_(cx, cy, r + 1, shade(baseHex, SHADE_OUTLINE)), C_(cx, cy, r, baseHex)];
    if (opts.light !== false) ops.push(C_(cx - r * 0.32, cy - r * 0.32, r * 0.46, shade(baseHex, SHADE_LIGHT)));
    if (opts.spec !== false) ops.push(C_(cx - r * 0.42, cy - r * 0.42, r * 0.18, shade(baseHex, SHADE_SPEC)));
    return ops;
  }
  function wedge(pts, baseHex, opts) {
    opts = opts || {};
    var cx = 0, cy = 0, i;
    for (i = 0; i < pts.length; i++) { cx += pts[i][0]; cy += pts[i][1]; }
    cx /= pts.length; cy /= pts.length;
    var expand = opts.expand == null ? 1.24 : opts.expand;
    var outlinePts = pts.map(function (p) { return [cx + (p[0] - cx) * expand, cy + (p[1] - cy) * expand]; });
    return [P_(outlinePts, shade(baseHex, SHADE_OUTLINE)), P_(pts, baseHex)];
  }

  // 22x32 cell, fighter always AUTHORED facing right (toward the opponent); the rival's
  // draw call passes flip=true so the SAME ops mirror correctly for the left-facing side.
  function buildFighterOps(c, pose) {
    pose = pose || {};
    var legL = pose.legL || 0, legR = pose.legR || 0, lean = pose.lean || 0;
    var armFwd = pose.armFwd || 0, kickLeg = pose.kickLeg || 0, crouch = pose.crouch || 0;
    var guard = !!pose.guard, parryGuard = !!pose.parryGuard, throwArm = pose.throwArm || 0;
    var stagger = pose.stagger || 0;
    var ops = [];
    // legs (outline+base+shadow(lower)+rim-light(upper)) — kick swaps the forward leg for a wedge.
    ops.push.apply(ops, block(6 + legL + stagger, 22 + crouch, 4, 9 - crouch * 0.3, c.limb, { shadowFrac: 0.45, lightFracH: 0.3 }));
    if (kickLeg > 0) {
      ops.push.apply(ops, wedge([[12, 24 + crouch], [12 + 15 * kickLeg, 21], [12 + 15 * kickLeg, 26], [12, 29]], c.limb, { expand: 1.15 }));
    } else {
      ops.push.apply(ops, block(12 + legR + stagger, 22 + crouch, 4, 9 - crouch * 0.3, c.limb, { shadowFrac: 0.55, lightFracH: 0.22 }));
    }
    // back arm — behind the torso, deeper shadow, no rim-light of its own.
    ops.push.apply(ops, block(4 + lean, 11 + crouch, 3, 9, c.limb, { light: false, shadowFrac: 0.6 }));
    // torso — the biggest read; full 3-step shade, rim-light toward the "camera" side.
    ops.push.apply(ops, block(5 + lean + stagger * 0.4, 10 + crouch, 12, 12, c.torso, { shadowFrac: 0.4, lightFracW: 0.58, lightFracH: 0.34 }));
    // head — outline+base+rim-light+specular dot (the glossy cel-shaded tell).
    ops.push.apply(ops, blob(11 + lean + stagger * 0.5, 6 + crouch, 5, c.skin));
    // front arm: guard (crossed, accent-tinted) / parry (brighter accent flash) / strike (wedge) / throw (reaching wedge) / rest.
    if (armFwd > 0) {
      ops.push.apply(ops, wedge([[17 + lean, 11 + crouch], [17 + lean + 13 * armFwd, 13 + crouch],
        [17 + lean + 13 * armFwd, 17 + crouch], [17 + lean, 19 + crouch]], c.accent, { expand: 1.1 }));
    } else if (throwArm > 0) {
      ops.push.apply(ops, wedge([[17 + lean, 12], [17 + lean + 16 * throwArm, 10],
        [17 + lean + 16 * throwArm, 20], [17 + lean, 18]], c.accent, { expand: 1.08 }));
      ops.push.apply(ops, wedge([[16 + lean, 18], [16 + lean + 14 * throwArm, 17],
        [16 + lean + 14 * throwArm, 24], [16 + lean, 23]], c.accent, { expand: 1.08 }));
    } else if (parryGuard) {
      ops.push.apply(ops, block(14 + lean, 10 + crouch, 5, 11, c.parryTint, { shadowFrac: 0.3, lightFracH: 0.5 }));
      ops.push.apply(ops, block(12 + lean, 13 + crouch, 5, 5, c.parryTint, { shadow: false }));
    } else if (guard) {
      ops.push.apply(ops, block(14 + lean, 11 + crouch, 4, 10, c.accent, { shadowFrac: 0.4 }));
      ops.push.apply(ops, block(12 + lean, 14 + crouch, 4, 4, c.accent, { shadow: false }));
    } else {
      ops.push.apply(ops, block(17 + lean, 11 + crouch, 3, 9, c.limb, { shadowFrac: 0.35, lightFracH: 0.3 }));
    }
    return ops;
  }
  function clipsFor(c) {
    return {
      idle:      [buildFighterOps(c, { guard: true })],
      walk:      [buildFighterOps(c, { legL: -2, legR: 2, guard: true }), buildFighterOps(c, { guard: true }),
                  buildFighterOps(c, { legL: 2, legR: -2, guard: true }), buildFighterOps(c, { guard: true })],
      strike:    [buildFighterOps(c, { armFwd: 0.3, lean: 1 }), buildFighterOps(c, { armFwd: 1, lean: 2 }), buildFighterOps(c, { armFwd: 0.4, lean: 1 })],
      kick:      [buildFighterOps(c, { kickLeg: 0.2, crouch: 1, lean: -1 }), buildFighterOps(c, { kickLeg: 1, lean: 2 }), buildFighterOps(c, { kickLeg: 0.4, lean: 1 })],
      parry:     [buildFighterOps(c, { parryGuard: true, lean: -1 }), buildFighterOps(c, { parryGuard: true, lean: 0 })],
      hit:       [buildFighterOps(c, { lean: -3 }), buildFighterOps(c, { lean: -1 })],
      stagger:   [buildFighterOps(c, { lean: -2, stagger: 1 }), buildFighterOps(c, { lean: 2, stagger: -1 })],
      telegraph: [buildFighterOps(c, { crouch: 1, lean: -1, guard: true }), buildFighterOps(c, { crouch: 2, lean: -2, guard: true })],
      throw:     [buildFighterOps(c, { throwArm: 0.5, lean: 1 }), buildFighterOps(c, { throwArm: 1, lean: 2, crouch: 1 })],
      ko:        [buildFighterOps(c, { lean: -4, crouch: 2 })]
    };
  }
  var COLORS = {
    player: { skin: HOUSE.ink, torso: HOUSE.cyan, limb: shade(HOUSE.cyan, -0.35), accent: shade(HOUSE.cyan, 0.15), parryTint: HOUSE.gold },
    rival:  { skin: HOUSE.ink, torso: HOUSE.magenta, limb: shade(HOUSE.magenta, -0.35), accent: shade(HOUSE.magenta, 0.15), parryTint: HOUSE.gold }
  };
  var CELL = { w: 22, h: 32 };
  var PlayerAtlas = null, RivalAtlas = null, PlayerAnim = null, RivalAnim = null;
  if (RV) {
    try {
      var c64pal = RV.palette.get("c64");
      PlayerAtlas = RV.sprite.createAtlas({ cell: CELL, palette: c64pal, clips: clipsFor(COLORS.player) });
      RivalAtlas = RV.sprite.createAtlas({ cell: CELL, palette: c64pal, clips: clipsFor(COLORS.rival) });
      PlayerAnim = RV.sprite.createAnimator(PlayerAtlas, { clip: "idle", fps: 6, loop: true });
      RivalAnim = RV.sprite.createAnimator(RivalAtlas, { clip: "idle", fps: 6, loop: true });
    } catch (e) { PlayerAtlas = null; RivalAtlas = null; PlayerAnim = null; RivalAnim = null; }
  }
  // Fallback: same clip vocabulary, one flat-ish rect per fighter (draw() below guards every
  // atlas call, so a missing atlas degrades gracefully rather than throwing).
  function drawFallbackFighter(bctx, x, y, w, h, torsoColor, flip) {
    bctx.fillStyle = torsoColor; bctx.fillRect(x, y, w, h);
  }

  /* ---- decorative dojo backdrop: 2-layer parallax pillars + a copper sky/floor gradient
   * with real tonal variation (two DIFFERENT adjacent-ramp stops, never a flat single-hex
   * fill) so the C64 dither pass actually speckles instead of reading flat (leverage-map
   * gotcha). Rotates a small palette-tint variant "between rounds" per the genome. ------- */
  var BACKDROP_VARIANTS = [
    { sky0: shade(HOUSE.violet, 0.05), sky1: HOUSE.void, floor0: shade(HOUSE.bg1, 0.08), floor1: HOUSE.void, accent: HOUSE.violet },
    { sky0: shade(HOUSE.crimson, -0.1), sky1: HOUSE.void, floor0: shade(HOUSE.bg1, 0.02), floor1: HOUSE.void, accent: HOUSE.crimson },
    { sky0: shade(HOUSE.cyan, -0.2), sky1: HOUSE.void, floor0: shade(HOUSE.bg1, 0.1), floor1: HOUSE.void, accent: HOUSE.cyan },
    { sky0: shade(HOUSE.gold, -0.25), sky1: HOUSE.void, floor0: shade(HOUSE.bg1, 0.06), floor1: HOUSE.void, accent: HOUSE.gold }
  ];
  var bgParallax = null, lastCameraX = 0, backdrop = BACKDROP_VARIANTS[0];
  if (RV) {
    try {
      bgParallax = RV.parallax.create({
        layers: [
          { speed: 0.2, tileWidth: 40, draw: function (c2, x, y, w, h) {
              c2.save(); c2.globalAlpha = 0.5; c2.fillStyle = backdrop.accent; c2.fillRect(x + 6, 40, 6, 96); c2.restore();
            } },
          { speed: 0.05, tileWidth: 80, draw: function (c2, x, y, w, h) {
              c2.save(); c2.globalAlpha = 0.14; c2.fillStyle = HOUSE.ink; c2.beginPath(); c2.arc(x + 40, 30, 22, 0, Math.PI * 2); c2.fill(); c2.restore();
            } }
        ]
      });
    } catch (e) { bgParallax = null; }
  }

  /* ---- gameplay constants ---------------------------------------------------------------- */
  var STEP_MS = 1000 / 60, STEP_S = STEP_MS / 1000;
  var LANE_MIN = 14, LANE_MAX = 146, MIN_GAP = 12;
  var GROUND_Y = 150, DRAW_W = 26, DRAW_H = 38;
  var MOVE_SPEED = 46;
  var HP_MAX = 100, STAMINA_MAX = 100, STAGGER_S = 1.6, STAGGER_REGEN = 35;

  var STRIKE_RANGE = 34, KICK_RANGE = 44, THROW_RANGE = 22, ENGAGE_RANGE = 40, GB_SAFE_RANGE = 48; // strictly < GB_RANGE_AI*1.3 (52) so a real retreat lands inside both the whiff-guard and the dodge-reward branch
  var STRIKE_RANGE_AI = 34, SWEEP_RANGE_AI = 44, GB_RANGE_AI = 40;

  var STRIKE_WINDUP = 0.10, STRIKE_ACTIVE = 0.07, STRIKE_RECOVER = 0.16, STRIKE_DMG = 9, STRIKE_STAM_AI = 10;
  var KICK_WINDUP = 0.16, KICK_ACTIVE = 0.09, KICK_RECOVER = 0.26, KICK_DMG = 15, KICK_STAM_AI = 16;
  var PARRY_POSE_S = 0.22, PARRY_RECOVER_S = 0.15;
  var THROW_WINDUP = 0.14, THROW_ACTIVE = 0.08, THROW_RECOVER = 0.3, THROW_DMG = 34;

  var GUARD_CHIP_STRIKE = 6, GUARD_STAM_STRIKE = 12;
  var FULL_STRIKE_DMG = 14, FULL_SWEEP_DMG = 18, FULL_GB_DMG = 22;
  var GUARD_CHIP_GB = 10, GUARD_STAM_GB = 34;
  var PARRY_STAM_REFILL = 20, INTERCEPT_STAM_REFILL = 18;
  var COUNTER_MULT = 1.8, COUNTER_WINDOW_S = 0.45, DODGE_OPEN_S = 0.4, GB_GUARD_STAM_AI = 18;

  var ATTACK_ACTIVE_AI_S = 0.10, ATTACK_RECOVER_AI_S = 0.4, FEINT_RECOVER_AI_S = 0.28;
  var ROUND_TIME_MAX = 45, ROUND_WIN_TARGET = 3;

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  /* ---- deterministic RNG (mulberry32) — reproducible AI patterns for QA replay --------- */
  var _seed = 0x9e3779b9;
  function seedRng(n) { _seed = (0x9e3779b9 ^ (n * 2654435761)) >>> 0; }
  function rng() {
    _seed |= 0; _seed = (_seed + 0x6D2B79F5) | 0;
    var t = Math.imul(_seed ^ (_seed >>> 15), 1 | _seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /* ---- ladder→escalate tier tuning: reaction speed, tell-duration, feint frequency ------ */
  function tierTellDuration(tier) { return clamp(0.9 - (tier - 1) * 0.045, 0.4, 0.9); }
  function tierFeintChance(tier) { return clamp(0.05 + (tier - 1) * 0.02, 0.05, 0.3); }
  function tierAIParryChance(tier) { return clamp(0.05 + (tier - 1) * 0.04, 0.05, 0.55); }
  function tierAICooldown(tier) { return clamp(1.6 - (tier - 1) * 0.08, 0.7, 1.6); }
  function tierAISpeed(tier) { return clamp(40 + (tier - 1) * 2, 40, 62); }

  var TELL_TYPES = ["strike", "sweep", "guardbreak"];
  var TELL_WEIGHTS = { strike: 0.45, sweep: 0.30, guardbreak: 0.25 };
  var TELL_ICON = {
    strike: { shape: "triangle", color: HOUSE.crimson, hint: "PARRY" },
    sweep: { shape: "diamond", color: HOUSE.gold, hint: "KICK" },
    guardbreak: { shape: "square", color: HOUSE.violet, hint: "BACK" }
  };

  /* ---- match/round build: fresh rival stats + backdrop rotation + reset both fighters --- */
  function buildMatch(tier) {
    seedRng(((tier * 2654435761) ^ 0x9e3779b9) >>> 0);
    S.tier = tier;
    S.roundWinsP = 0; S.roundWinsAI = 0;
    S.rivalName = "RIVAL " + tier;
    S.tellDuration = tierTellDuration(tier);
    S.feintChance = tierFeintChance(tier);
    S.aiParryChance = tierAIParryChance(tier);
    S.aiCooldown0 = tierAICooldown(tier);
    S.aiSpeed = tierAISpeed(tier);
    emit("level", tier, "count");
    buildRound();
  }
  function buildRound() {
    S.roundIndexGlobal = (S.roundIndexGlobal || 0) + 1;
    backdrop = BACKDROP_VARIANTS[(S.roundIndexGlobal - 1) % BACKDROP_VARIANTS.length];
    if (bgParallax) bgParallax.reset();
    S.player = {
      x: LANE_MIN + 24, hp: HP_MAX, stamina: STAMINA_MAX, facing: 1,
      state: "idle", attack: { type: null, phase: null, t: 0, resolved: false, armedIntercept: false },
      parry: { active: false, phase: null, t: 0 },
      throwAtk: { active: false, phase: null, t: 0, resolved: false },
      staggerT: 0, hitFlash: 0, counterOpen: false, counterOpenT: 0
    };
    S.ai = {
      x: LANE_MAX - 24, hp: HP_MAX, stamina: STAMINA_MAX,
      state: "idle", t: 0, cooldown: 0.6, tellType: null, feinted: false, feintRolled: false, gbSafeCrossed: false,
      recoverDur: ATTACK_RECOVER_AI_S, staggerT: 0, hitFlash: 0, counterOpen: false, counterOpenT: 0
    };
    S.roundTime = ROUND_TIME_MAX;
    S.roundFreezeT = 0;
    S.feedback = null;
    S.banner = null;
    if (PlayerAnim) PlayerAnim.setClip("idle", { resetFrame: true });
    if (RivalAnim) RivalAnim.setClip("idle", { resetFrame: true });
    hud();
  }

  /* ---- DOM refs --------------------------------------------------------------------------- */
  var els = {
    score: document.getElementById("score"), best: document.getElementById("best"),
    lives: document.getElementById("lives"), tier: document.getElementById("tier"),
    time: document.getElementById("time"),
    overlay: document.getElementById("overlay"), title: document.getElementById("title"),
    tag: document.getElementById("tag"), start: document.getElementById("start"),
    shareWrap: document.getElementById("share-wrap"), share: document.getElementById("share"),
    status: document.getElementById("a11y-status")
  };

  var best = +(localStorage.getItem("oct.parrytempo.best") || 0);
  if (els.best) els.best.textContent = best;

  /* ---- beat-my-tempo deep link (?s=&p=) -------------------------------------------------- */
  var q = new URLSearchParams(location.search);
  var rivalScore = +q.get("s") || 0, rival = q.get("p") || "";

  /* ---- flags.json → monetization slots --------------------------------------------------- */
  fetch("./flags.json").then(function (r) { return r.json(); }).then(function (f) {
    var slots = (f && f.slots) || {};
    VARIANT = (f && f.experiment && f.experiment.variant) || "A";
    Object.keys(slots).forEach(function (k) {
      var on = slots[k] && slots[k].on;
      var el = document.querySelector('[data-slot="' + k + '"]');
      if (el && on) {
        el.classList.add("on");
        if (k === "cabinet_banner") emit("ad_impression", 1, "count", { network: (slots[k].network || "house") });
        if (k === "insert_coin_jar") {
          el.href = "https://ko-fi.com/octagonal";
          el.addEventListener("click", function () {
            emit("coin_insert", 1, "count");
            emit("checkout_step", 1, "count", { step: "jar_click" });
          });
        }
      }
    });
  }).catch(function () {/* flags optional */ });

  /* ---- arcade control deck (engine/arcade-controls.js) -----------------------------------
   * dpad "move" (advance/retreat — retreat is the correct answer to a GUARD-BREAK tell) +
   * STRIKE (offense; the correct answer is never STRIKE — it's PARRY) + KICK (offense, OR
   * the matching intercept vs a SWEEP tell if pressed while the rival is telegraphing) +
   * PARRY (pure defense — the matching counter vs a STRIKE tell) + THROW (a grapple finisher
   * that only lands on a staggered/guard-broken rival). */
  var deck = null;
  (function mountDeck() {
    try {
      var mountEl = document.getElementById("controls");
      if (mountEl && window.ArcadeControls) {
        deck = window.ArcadeControls.mount({
          mount: mountEl, theme: "synthwave",
          layout: [
            { id: "move", type: "dpad", side: "left", label: "MOVE",
              keys: { left: ["ArrowLeft", "KeyA"], right: ["ArrowRight", "KeyD"] } },
            { id: "parry", type: "button", side: "center", label: "◇", sub: "parry",
              ariaLabel: "Parry — the matching counter to a STRIKE tell", keys: ["KeyS", "ShiftLeft", "ShiftRight"] },
            { id: "throw", type: "button", side: "center", label: "◈", sub: "throw",
              ariaLabel: "Throw — finishes a staggered rival", keys: ["KeyV"] },
            { id: "kick", type: "button", side: "right", label: "▽", sub: "kick",
              ariaLabel: "Kick — attack, or the matching counter to a SWEEP tell", keys: ["KeyX", "KeyC"] },
            { id: "strike", type: "button", side: "right", label: "△", sub: "strike",
              ariaLabel: "Strike — quick attack", keys: ["Space", "KeyZ"] }
          ]
        });
      }
    } catch (e) { deck = null; }
  })();

  /* ---- keyboard fallback (only consulted when the deck failed to mount) ----------------- */
  var kb = { left: false, right: false, strike: false, kick: false, parry: false, thr: false,
    strikeJP: false, kickJP: false, parryJP: false, throwJP: false };
  var KB_DIR = { ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right" };
  addEventListener("keydown", function (e) {
    if (e.key === "Escape") { if (S && S.mode === "play") togglePause(); return; }
    if (deck) {
      if ((e.key === " " && !S) || (e.key === "Enter" && (!S || S.mode !== "play"))) { primaryAction(); e.preventDefault(); }
      return;
    }
    if (e.repeat) return;
    var d = KB_DIR[e.code];
    if (d) { kb[d] = true; e.preventDefault(); return; }
    if (e.code === "Space" || e.code === "KeyZ") { kb.strikeJP = true; e.preventDefault(); return; }
    if (e.code === "KeyX" || e.code === "KeyC") { kb.kickJP = true; e.preventDefault(); return; }
    if (e.code === "KeyS" || e.code === "ShiftLeft" || e.code === "ShiftRight") { kb.parryJP = true; e.preventDefault(); return; }
    if (e.code === "KeyV") { kb.throwJP = true; e.preventDefault(); return; }
    if (e.key === "Enter") { primaryAction(); e.preventDefault(); }
  });
  addEventListener("keyup", function (e) {
    if (deck) return;
    var d = KB_DIR[e.code]; if (d) kb[d] = false;
  });
  if (els.start) els.start.addEventListener("click", primaryAction);
  if (els.share) els.share.addEventListener("click", share);

  /* ---- STICKY EDGE LATCH (the mandatory fighting-game input fix — see header note) ------
   * readInput() runs once per rAF and OR-latches each button edge into a pending* flag that
   * survives across frames. Only the fixed-timestep substep loop (loop(), below) may
   * transfer pending->input and clear it — one substep at a time — guaranteeing every press
   * registers exactly once, however the rAF cadence lines up against STEP_MS. */
  var pendingStrike = false, pendingKick = false, pendingParry = false, pendingThrow = false;
  var _inputCounts = { strike: 0, kick: 0, parry: 0, thr: 0 }; // debug-only latch-verification counters
  function readInput() {
    var out;
    if (deck) {
      var st = deck.state();
      out = {
        mx: (st.move.right ? 1 : 0) - (st.move.left ? 1 : 0),
        strikeJustPressed: st.strike.justPressed, kickJustPressed: st.kick.justPressed,
        parryJustPressed: st.parry.justPressed, throwJustPressed: st.throw.justPressed
      };
      deck.frameEnd();
    } else {
      out = {
        mx: (kb.right ? 1 : 0) - (kb.left ? 1 : 0),
        strikeJustPressed: kb.strikeJP, kickJustPressed: kb.kickJP, parryJustPressed: kb.parryJP, throwJustPressed: kb.throwJP
      };
      kb.strikeJP = false; kb.kickJP = false; kb.parryJP = false; kb.throwJP = false;
    }
    // Transfer the just-captured edge into the sticky latch. Never clear a pending* flag
    // here — only the substep loop (the actual consumer) may do that.
    if (out.strikeJustPressed) pendingStrike = true;
    if (out.kickJustPressed) pendingKick = true;
    if (out.parryJustPressed) pendingParry = true;
    if (out.throwJustPressed) pendingThrow = true;
    out.mx = out.mx || 0;
    return out;
  }
  var NEUTRAL_INPUT = { mx: 0, strikeJustPressed: false, kickJustPressed: false, parryJustPressed: false, throwJustPressed: false };

  /* ---- state --------------------------------------------------------------------------- */
  var S = null;
  var particles = [], shake = 0, flash = 0;
  var animClock = 0; // cosmetic-only render clock (tempo-ring pulse, telegraphs); never read by gameplay/collision code
  function pulseAlpha(freqHz, base, amp) { return reduce ? (base + amp * 0.55) : (base + amp * Math.sin(animClock * freqHz)); }

  function startGame() {
    S = { mode: "play", score: 0, startTs: Date.now(), last: performance.now(), acc: 0, roundIndexGlobal: 0 };
    particles = []; shake = 0; flash = 0;
    buildMatch(1);
    els.overlay.classList.add("hide");
    emit("play_start", 1, "count");
    requestAnimationFrame(loop);
  }

  /* ---- shared helpers --------------------------------------------------------------------- */
  function dist() { return S.ai.x - S.player.x; }
  function separate() {
    var gap = S.ai.x - S.player.x;
    if (gap < MIN_GAP) {
      var push = (MIN_GAP - gap) / 2;
      S.player.x = clamp(S.player.x - push, LANE_MIN, LANE_MAX);
      S.ai.x = clamp(S.ai.x + push, LANE_MIN, LANE_MAX);
    }
  }
  function isPlayerCommitted() {
    var p = S.player;
    return (p.attack.type != null) || p.parry.active || p.throwAtk.active;
  }
  function isAICommitted() {
    var st = S.ai.state;
    return st === "tell" || st === "active" || st === "recover" || st === "feintRecover";
  }
  function burst(x, y, color, n) {
    if (reduce) { if (n > 5) n = 5; }
    for (var i = 0; i < n; i++) {
      var a = Math.random() * Math.PI * 2, spd = 30 + Math.random() * 90;
      particles.push({ x: x, y: y, vx: Math.cos(a) * spd, vy: Math.sin(a) * spd, t: 1, color: color, len: 2 + Math.random() * 3 });
    }
  }
  function updateParticles(dt) {
    for (var i = particles.length - 1; i >= 0; i--) {
      var p = particles[i];
      p.t -= dt * 1.5;
      if (p.t <= 0) { particles.splice(i, 1); continue; }
      p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.96; p.vy *= 0.96;
    }
    if (shake > 0) shake = Math.max(0, shake - dt * 24);
    if (flash > 0) flash = Math.max(0, flash - dt * 2.4);
  }
  function showBanner(text) { S.banner = { text: text, t: 1.4 }; }
  function showFeedback(text, color) { S.feedback = { text: text, t: 0.6, color: color }; }
  function addScore(n) {
    S.score += n; hud();
    emit("score", S.score, "count", { tier: S.tier });
  }

  /* ---- damage / stamina / stagger resolution (symmetric player<->ai) -------------------- */
  function applyDamage(who, dmg, opts) {
    opts = opts || {};
    var f = who === "player" ? S.player : S.ai;
    f.hp = Math.max(0, f.hp - dmg);
    f.hitFlash = 0.18;
    if (!reduce) { shake = Math.min(10, shake + dmg * 0.3); flash = Math.max(flash, dmg >= 22 ? 0.35 : 0.15); }
    var x = who === "player" ? S.player.x : S.ai.x;
    burst(x, GROUND_Y - 20, opts.color || HOUSE.crimson, dmg >= 22 ? 16 : 9);
    if (f.hp <= 0) { f.hp = 0; roundOver(who === "player" ? "ai" : "player"); }
  }
  function drainStaminaGuard(who, staminaCost) {
    var f = who === "player" ? S.player : S.ai;
    f.stamina = Math.max(0, f.stamina - staminaCost);
    if (f.stamina <= 0) enterStagger(who);
  }
  function refillStamina(who, n) {
    var f = who === "player" ? S.player : S.ai;
    f.stamina = Math.min(STAMINA_MAX, f.stamina + n);
  }
  function enterStagger(who) {
    var f = who === "player" ? S.player : S.ai;
    if (f.staggerT > 0) return;
    f.staggerT = STAGGER_S;
    Sound.play("staggerIn"); if (!reduce) shake = Math.min(10, shake + 5);
    announce((who === "player" ? "You" : S.rivalName) + " staggered — guard broken!");
  }
  function openCounter(who, durationS) {
    var f = who === "player" ? S.player : S.ai;
    f.counterOpen = true; f.counterOpenT = durationS;
  }

  /* ---- player offense resolution (vs AI's guard/commit/stagger state) ------------------- */
  function resolvePlayerAttackHit(dmgNormal, staminaCostAI) {
    var ai = S.ai;
    if (ai.staggerT > 0) { applyDamage("ai", dmgNormal, { color: HOUSE.gold }); Sound.play("fullHit"); return; }
    if (ai.counterOpen) {
      applyDamage("ai", Math.round(dmgNormal * COUNTER_MULT), { color: HOUSE.gold });
      ai.counterOpen = false; ai.counterOpenT = 0;
      addScore(140 + S.tier * 12);
      Sound.play("fullHit");
      showFeedback("COUNTER!", HOUSE.gold);
      return;
    }
    if (isAICommitted()) { applyDamage("ai", dmgNormal, { color: HOUSE.crimson }); Sound.play("fullHit"); return; }
    if (rng() < S.aiParryChance) { Sound.play("dodgeGood"); showFeedback("BLOCKED", HOUSE.dim); return; }
    applyDamage("ai", Math.round(dmgNormal * 0.55), { color: HOUSE.dim });
    drainStaminaGuard("ai", staminaCostAI);
    Sound.play("guardChip");
  }

  /* ---- AI tell resolution (vs player's guard/commit/parry/position state) --------------- */
  function resolveTellHit() {
    var ai = S.ai, tellType = ai.tellType, d = dist();
    if (tellType === "strike") {
      if (d > STRIKE_RANGE_AI * 1.3) return; // rival's own tell whiffed at range — nothing to resolve
      if (S.player.parry.active && S.player.parry.phase === "pose") {
        parrySuccess(); return;
      }
      if (S.player.parry.active || isPlayerCommitted()) { fullHitPlayer(FULL_STRIKE_DMG, "strike"); return; }
      guardAbsorbPlayer(GUARD_CHIP_STRIKE, GUARD_STAM_STRIKE);
      return;
    }
    if (tellType === "sweep") {
      if (d > SWEEP_RANGE_AI * 1.3) return;
      if (S.player.attack.type === "kick" && S.player.attack.armedIntercept) { interceptSuccess(); return; }
      fullHitPlayer(FULL_SWEEP_DMG, "sweep"); // sweep always bypasses passive guard
      return;
    }
    // guardbreak — a latched safe-threshold crossing (see tickAI's "tell" case) always pays out
    // the dodge, even if the retreat carries the player on past the AI's own whiff-range by the
    // time this resolves (e.g. all the way to the lane clamp) — the crossing frame is what counts.
    if (ai.gbSafeCrossed) { dodgeSuccess(); return; }
    if (d > GB_RANGE_AI * 1.3) return;
    if (d >= GB_SAFE_RANGE) { dodgeSuccess(); return; }
    if (S.player.parry.active || isPlayerCommitted()) { fullHitPlayer(FULL_GB_DMG, "guardbreak"); return; }
    applyDamage("player", GUARD_CHIP_GB, { color: HOUSE.dim });
    drainStaminaGuard("player", GUARD_STAM_GB);
    Sound.play("guardChip");
  }
  function fullHitPlayer(dmg, kind) {
    applyDamage("player", dmg, { color: HOUSE.crimson });
    Sound.play("fullHit");
    showFeedback(kind === "sweep" ? "SWEPT!" : "HIT!", HOUSE.crimson);
  }
  function guardAbsorbPlayer(chip, stamCost) {
    applyDamage("player", chip, { color: HOUSE.dim });
    drainStaminaGuard("player", stamCost);
    Sound.play("guardChip");
  }
  function parrySuccess() {
    S.player.parry.active = false; S.player.parry.phase = null; S.player.parry.t = 0;
    refillStamina("player", PARRY_STAM_REFILL);
    openCounter("ai", COUNTER_WINDOW_S);
    aiEnterRecover(COUNTER_WINDOW_S + 0.1);
    addScore(120 + S.tier * 10);
    Sound.play("parryGood");
    showFeedback("PARRY!", HOUSE.cyan);
  }
  function interceptSuccess() {
    refillStamina("player", INTERCEPT_STAM_REFILL);
    applyDamage("ai", 10, { color: HOUSE.gold });
    openCounter("ai", COUNTER_WINDOW_S);
    aiEnterRecover(COUNTER_WINDOW_S + 0.1);
    addScore(120 + S.tier * 10);
    Sound.play("dodgeGood");
    showFeedback("INTERCEPT!", HOUSE.gold);
  }
  function dodgeSuccess() {
    addScore(120 + S.tier * 10); // parity with parrySuccess()/interceptSuccess() — all 3 triangle legs now weigh the same
    aiEnterRecover(DODGE_OPEN_S);
    Sound.play("dodgeGood");
    showFeedback("DODGE!", HOUSE.violet);
  }
  function aiEnterRecover(durationS) {
    var ai = S.ai;
    ai.state = "recover"; ai.t = 0; ai.recoverDur = durationS;
  }

  /* ---- player action state machine ------------------------------------------------------- */
  function startPlayerStrike() {
    var p = S.player;
    p.attack = { type: "strike", phase: "windup", t: 0, resolved: false, armedIntercept: false };
    if (PlayerAnim) PlayerAnim.setClip("strike", { resetFrame: true });
  }
  function startPlayerKick() {
    var p = S.player;
    p.attack = { type: "kick", phase: "windup", t: 0, resolved: false, armedIntercept: S.ai.state === "tell" };
    if (PlayerAnim) PlayerAnim.setClip("kick", { resetFrame: true });
  }
  function startPlayerParry() {
    var p = S.player;
    p.parry = { active: true, phase: "pose", t: 0 };
    if (PlayerAnim) PlayerAnim.setClip("parry", { resetFrame: true });
  }
  function startPlayerThrow() {
    var p = S.player;
    p.throwAtk = { active: true, phase: "windup", t: 0, resolved: false };
    if (PlayerAnim) PlayerAnim.setClip("throw", { resetFrame: true });
  }
  function updatePlayerAttack(dt) {
    var a = S.player.attack; if (!a.type) return;
    a.t += dt;
    var windup = a.type === "strike" ? STRIKE_WINDUP : KICK_WINDUP;
    var active = a.type === "strike" ? STRIKE_ACTIVE : KICK_ACTIVE;
    var recover = a.type === "strike" ? STRIKE_RECOVER : KICK_RECOVER;
    if (a.phase === "windup" && a.t >= windup) { a.phase = "active"; a.t = 0; }
    else if (a.phase === "active") {
      if (!a.resolved) {
        a.resolved = true;
        if (dist() <= (a.type === "strike" ? STRIKE_RANGE : KICK_RANGE)) {
          resolvePlayerAttackHit(a.type === "strike" ? STRIKE_DMG : KICK_DMG, a.type === "strike" ? STRIKE_STAM_AI : KICK_STAM_AI);
          Sound.play(a.type);
        }
      }
      if (a.t >= active) { a.phase = "recover"; a.t = 0; }
    } else if (a.phase === "recover" && a.t >= recover) {
      S.player.attack = { type: null, phase: null, t: 0, resolved: false, armedIntercept: false };
      if (PlayerAnim) PlayerAnim.setClip("idle", { resetFrame: false });
    }
  }
  function updatePlayerParry(dt) {
    var pr = S.player.parry; if (!pr.active) return;
    pr.t += dt;
    if (pr.phase === "pose" && pr.t >= PARRY_POSE_S) { pr.phase = "recover"; pr.t = 0; Sound.play("parryWhiff"); }
    else if (pr.phase === "recover" && pr.t >= PARRY_RECOVER_S) {
      pr.active = false; pr.phase = null; pr.t = 0;
      if (PlayerAnim) PlayerAnim.setClip("idle", { resetFrame: false });
    }
  }
  function updatePlayerThrow(dt) {
    var t = S.player.throwAtk; if (!t.active) return;
    t.t += dt;
    if (t.phase === "windup" && t.t >= THROW_WINDUP) { t.phase = "active"; t.t = 0; }
    else if (t.phase === "active") {
      if (!t.resolved) {
        t.resolved = true;
        if (S.ai.staggerT > 0 && dist() <= THROW_RANGE) {
          applyDamage("ai", THROW_DMG, { color: HOUSE.gold });
          S.ai.staggerT = 0; S.ai.stamina = STAGGER_REGEN;
          addScore(250 + S.tier * 20); tokens(2);
          Sound.play("throwHit");
          showFeedback("THROW!", HOUSE.gold);
        } else {
          Sound.play("throwWhiff");
          showFeedback("MISS", HOUSE.dim);
        }
      }
      if (t.t >= THROW_ACTIVE) { t.phase = "recover"; t.t = 0; }
    } else if (t.phase === "recover" && t.t >= THROW_RECOVER) {
      S.player.throwAtk = { active: false, phase: null, t: 0, resolved: false };
      if (PlayerAnim) PlayerAnim.setClip("idle", { resetFrame: false });
    }
  }

  function tickPlayer(dt, input) {
    if (S.mode !== "play" || S.roundFreezeT > 0) return;
    var p = S.player; if (!p) return;
    if (p.staggerT > 0) {
      p.staggerT = Math.max(0, p.staggerT - dt);
      if (p.staggerT <= 0) p.stamina = STAGGER_REGEN;
    } else if (!isPlayerCommitted()) {
      if (input.mx !== 0) { p.x = clamp(p.x + input.mx * MOVE_SPEED * dt, LANE_MIN, LANE_MAX); }
      if (PlayerAnim) PlayerAnim.setClip(input.mx !== 0 ? "walk" : "idle", { resetFrame: false });
    }
    separate();
    if (p.staggerT <= 0 && !isPlayerCommitted()) {
      if (input.strikeJustPressed) startPlayerStrike();
      else if (input.kickJustPressed) startPlayerKick();
      else if (input.parryJustPressed) startPlayerParry();
      else if (input.throwJustPressed) startPlayerThrow();
    }
    updatePlayerAttack(dt);
    updatePlayerParry(dt);
    updatePlayerThrow(dt);
    if (p.hitFlash > 0) p.hitFlash = Math.max(0, p.hitFlash - dt);
    if (p.counterOpenT > 0) { p.counterOpenT -= dt; if (p.counterOpenT <= 0) p.counterOpen = false; }
    if (PlayerAnim) PlayerAnim.update(dt);
  }

  /* ---- AI decision loop (approach/tell/attack/recover/feint/stagger) -------------------- */
  function beginTell() {
    var ai = S.ai;
    var roll = rng(), acc = 0, chosen = "strike";
    for (var i = 0; i < TELL_TYPES.length; i++) {
      acc += TELL_WEIGHTS[TELL_TYPES[i]];
      if (roll <= acc) { chosen = TELL_TYPES[i]; break; }
    }
    ai.state = "tell"; ai.t = 0; ai.tellType = chosen; ai.feinted = false; ai.feintRolled = false; ai.gbSafeCrossed = false;
    if (RivalAnim) RivalAnim.setClip("telegraph", { resetFrame: true });
    Sound.play("tellCue");
  }
  function tickAI(dt) {
    if (S.mode !== "play" || S.roundFreezeT > 0) return;
    var ai = S.ai;
    if (ai.staggerT > 0) {
      ai.staggerT = Math.max(0, ai.staggerT - dt);
      if (ai.staggerT <= 0) { ai.stamina = STAGGER_REGEN; ai.state = "idle"; ai.cooldown = S.aiCooldown0 * 0.6; }
      if (RivalAnim) RivalAnim.setClip("stagger", { resetFrame: false });
      if (RivalAnim) RivalAnim.update(dt);
      return;
    }
    if (ai.hitFlash > 0) ai.hitFlash = Math.max(0, ai.hitFlash - dt);
    if (ai.counterOpenT > 0) { ai.counterOpenT -= dt; if (ai.counterOpenT <= 0) ai.counterOpen = false; }
    switch (ai.state) {
      case "idle": {
        var d = dist();
        if (d > ENGAGE_RANGE) { ai.x = clamp(ai.x - S.aiSpeed * dt, LANE_MIN, LANE_MAX); if (RivalAnim) RivalAnim.setClip("walk", { resetFrame: false }); }
        else if (RivalAnim) RivalAnim.setClip("idle", { resetFrame: false });
        separate();
        ai.cooldown -= dt;
        if (ai.cooldown <= 0 && d <= SWEEP_RANGE_AI * 1.1) beginTell();
        break;
      }
      case "tell": {
        // guardbreak retreat window: latch the dodge the FRAME the player first crosses the
        // safe threshold, rather than sampling distance only at the single instant the tell
        // resolves — a deliberate retreat that drifts back in before resolution still pays out.
        if (ai.tellType === "guardbreak" && !ai.gbSafeCrossed && dist() >= GB_SAFE_RANGE) ai.gbSafeCrossed = true;
        ai.t += dt;
        if (!ai.feintRolled && ai.t / S.tellDuration >= 0.55) {
          ai.feintRolled = true;
          if (rng() < S.feintChance) ai.feinted = true;
        }
        if (ai.feinted && ai.t >= S.tellDuration * 0.7) {
          ai.state = "feintRecover"; ai.t = 0;
          if (RivalAnim) RivalAnim.setClip("idle", { resetFrame: false });
        } else if (!ai.feinted && ai.t >= S.tellDuration) {
          ai.state = "active"; ai.t = 0;
          resolveTellHit();
        }
        break;
      }
      case "active": {
        ai.t += dt;
        if (ai.t >= ATTACK_ACTIVE_AI_S) {
          ai.state = "recover"; ai.t = 0; ai.recoverDur = ATTACK_RECOVER_AI_S;
          if (RivalAnim) RivalAnim.setClip("idle", { resetFrame: false });
        }
        break;
      }
      case "recover": {
        ai.t += dt;
        if (ai.t >= ai.recoverDur) { ai.state = "idle"; ai.t = 0; ai.cooldown = S.aiCooldown0; }
        break;
      }
      case "feintRecover": {
        ai.t += dt;
        if (ai.t >= FEINT_RECOVER_AI_S) { ai.state = "idle"; ai.t = 0; ai.cooldown = S.aiCooldown0 * 0.7; }
        break;
      }
    }
    if (RivalAnim) RivalAnim.update(dt);
  }

  /* ---- round / match lifecycle ------------------------------------------------------------ */
  function roundOver(winner) {
    if (winner === "player") {
      S.roundWinsP++;
      addScore(200 + S.tier * 20);
      Sound.play("roundWin");
      showBanner("ROUND WIN " + S.roundWinsP + "-" + S.roundWinsAI);
      announce("Round won! " + S.roundWinsP + "-" + S.roundWinsAI + ".");
    } else {
      S.roundWinsAI++;
      Sound.play("roundLose");
      showBanner("ROUND LOST " + S.roundWinsP + "-" + S.roundWinsAI);
      announce("Round lost. " + S.roundWinsP + "-" + S.roundWinsAI + ".");
      hud();
      if (S.roundWinsAI >= ROUND_WIN_TARGET) { S.roundFreezeT = 1.1; endGame(false); return; }
    }
    if (S.roundWinsP >= ROUND_WIN_TARGET) { matchWin(); return; }
    buildRound();
    S.roundFreezeT = 1.1;
  }
  function matchWin() {
    var tier = S.tier + 1;
    addScore(500 + S.tier * 50); tokens(5);
    Sound.play("matchWin");
    showBanner(S.rivalName + " DEFEATED!");
    announce(S.rivalName + " defeated! Tier " + tier + " begins.");
    buildMatch(tier);
    S.roundFreezeT = 1.3;
  }
  function roundTimeOut() {
    if (S.player.hp === S.ai.hp) { showBanner("TIME — SUDDEN DEATH REPLAY"); S.roundTime = ROUND_TIME_MAX; return; }
    roundOver(S.player.hp > S.ai.hp ? "player" : "ai");
  }

  function tickRound(dt) {
    if (S.mode !== "play") return;
    if (S.banner) { S.banner.t -= dt; if (S.banner.t <= 0) S.banner = null; }
    if (S.feedback) { S.feedback.t -= dt; if (S.feedback.t <= 0) S.feedback = null; }
    if (S.roundFreezeT > 0) { S.roundFreezeT = Math.max(0, S.roundFreezeT - dt); return; }
    S.roundTime -= dt;
    if (S.roundTime <= 0) { S.roundTime = 0; roundTimeOut(); }
  }

  function endGame(won) {
    S.mode = "over";
    Sound.play("over");
    var dur = Date.now() - S.startTs;
    emit("play_end", dur, "ms", { score: S.score, tier: S.tier });
    xp(S.score);
    if (S.score > best) { best = S.score; localStorage.setItem("oct.parrytempo.best", best); if (els.best) els.best.textContent = best; }
    els.title.textContent = "TEMPO BROKEN";
    els.tag.innerHTML = "score <b style='color:" + HOUSE.cyan + "'>" + S.score + "</b> · fell to " + S.rivalName + "<br>" +
      (S.score >= best ? "★ NEW BEST ★" : "best " + best) + " — insert coin to duel again";
    els.start.textContent = "▶ INSERT COIN";
    els.shareWrap.style.display = "";
    announce("Match over. Final score " + S.score + ".");
    els.overlay.classList.remove("hide");
  }

  /* ---- hud --------------------------------------------------------------------------------- */
  function hud() {
    if (!S) return;
    if (els.score) els.score.textContent = S.score;
    if (els.tier) els.tier.textContent = S.tier || 1;
    if (els.lives) els.lives.textContent = Math.max(0, ROUND_WIN_TARGET - (S.roundWinsAI || 0));
    if (els.time) els.time.textContent = Math.max(0, Math.ceil(S.roundTime || 0));
    if (els.status) {
      var sig = S.mode + "|" + S.tier + "|" + S.roundWinsP + "-" + S.roundWinsAI;
      if (sig !== S.lastSig && S.mode === "play") { S.lastSig = sig; announce(S.rivalName + ", round " + S.roundWinsP + "-" + S.roundWinsAI + ", score " + S.score + "."); }
    }
  }
  var _lastAnnounce = "";
  function announce(msg) { if (!els.status || msg === _lastAnnounce) return; _lastAnnounce = msg; els.status.textContent = msg; }

  /* ---- render: dojo backdrop (tonal-varied so the dither actually speckles) -------------- */
  function drawBackdrop(bctx) {
    var W = buf.width, H = buf.height;
    if (RV) {
      try { RV.gradient.copper(bctx, 0, 0, W, 96, [{ t: 0, color: backdrop.sky0 }, { t: 1, color: backdrop.sky1 }], { steps: 10, cacheKey: "pt-sky-" + backdrop.accent }); } catch (e) {}
      try { RV.gradient.copper(bctx, 0, 96, W, H - 96, [{ t: 0, color: backdrop.floor0 }, { t: 1, color: backdrop.floor1 }], { steps: 8, cacheKey: "pt-floor-" + backdrop.accent }); } catch (e) {}
    } else {
      bctx.fillStyle = backdrop.sky0; bctx.fillRect(0, 0, W, 96);
      bctx.fillStyle = backdrop.floor0; bctx.fillRect(0, 96, W, H - 96);
    }
    if (bgParallax) { try { bgParallax.render(bctx, W, H); } catch (e) {} }
    bctx.strokeStyle = shade(backdrop.accent, 0.2); bctx.lineWidth = 1.5;
    bctx.beginPath(); bctx.moveTo(0, GROUND_Y); bctx.lineTo(W, GROUND_Y); bctx.stroke();
    // faint floor texture noise (tonal variation the dither pass needs to bite into)
    for (var i = 0; i < 10; i++) {
      var fx = 8 + i * 15, fy = GROUND_Y + 4 + (i % 2) * 3;
      bctx.fillStyle = shade(backdrop.floor0, (i % 2 ? -0.06 : 0.06));
      bctx.fillRect(fx, fy, 8, 2);
    }
    // tempo-ring HUD flourish (theme: "a tempo-ring HUD pulsing on the beat") — cosmetic only.
    var ringA = pulseAlpha(2.6, 0.14, 0.1);
    bctx.save(); bctx.globalAlpha = ringA; bctx.strokeStyle = HOUSE.cyan; bctx.lineWidth = 2;
    bctx.beginPath(); bctx.arc(W / 2, GROUND_Y - 30, 46, 0, Math.PI * 2); bctx.stroke(); bctx.restore();
  }

  function drawBars(bctx) {
    var W = buf.width;
    // HP bars (mirrored)
    bctx.fillStyle = HOUSE.void; bctx.fillRect(6, 4, 62, 6); bctx.fillRect(W - 68, 4, 62, 6);
    bctx.fillStyle = HOUSE.cyan; bctx.fillRect(6, 4, 62 * clamp(S.player.hp / HP_MAX, 0, 1), 6);
    bctx.fillStyle = HOUSE.magenta; var aiw = 62 * clamp(S.ai.hp / HP_MAX, 0, 1); bctx.fillRect(W - 6 - aiw, 4, aiw, 6);
    // stamina bars
    bctx.fillStyle = shade(HOUSE.void, 0.05); bctx.fillRect(6, 11, 62, 3); bctx.fillRect(W - 68, 11, 62, 3);
    bctx.fillStyle = HOUSE.gold; bctx.fillRect(6, 11, 62 * clamp(S.player.stamina / STAMINA_MAX, 0, 1), 3);
    var aisw = 62 * clamp(S.ai.stamina / STAMINA_MAX, 0, 1); bctx.fillStyle = HOUSE.gold; bctx.fillRect(W - 6 - aisw, 11, aisw, 3);
    // round pips
    var pipX = W / 2 - 12;
    for (var i = 0; i < ROUND_WIN_TARGET * 2 - 1; i++) {
      var won = i < S.roundWinsP, lost = i < S.roundWinsAI;
      bctx.fillStyle = won ? HOUSE.cyan : (lost ? HOUSE.magenta : shade(HOUSE.dim, -0.2));
      bctx.fillRect(pipX + i * 6, 6, 4, 4);
    }
  }

  function drawFighter(bctx, atlas, anim, x, staggerT, flip, fallbackColor) {
    var y = GROUND_Y - DRAW_H;
    var bob = 0;
    var flicker = staggerT > 0 && Math.floor(animClock * 10) % 2 === 0;
    if (flicker) return;
    if (atlas && anim) atlas.draw(bctx, anim.clip(), anim.frame(), x - DRAW_W / 2, y, DRAW_W, DRAW_H, flip);
    else drawFallbackFighter(bctx, x - DRAW_W / 2, y, DRAW_W, DRAW_H, fallbackColor, flip);
  }
  function drawFighters(bctx) {
    drawFighter(bctx, PlayerAtlas, PlayerAnim, S.player.x, S.player.staggerT, false, HOUSE.cyan);
    drawFighter(bctx, RivalAtlas, RivalAnim, S.ai.x, S.ai.staggerT, true, HOUSE.magenta);
  }
  function drawParticles(bctx) {
    for (var i = 0; i < particles.length; i++) {
      var p = particles[i];
      bctx.globalAlpha = Math.max(0, p.t); bctx.fillStyle = p.color;
      bctx.fillRect(p.x - p.len / 2, p.y - p.len / 2, p.len, p.len);
    }
    bctx.globalAlpha = 1;
  }
  function drawBanner(bctx) {
    if (!S.banner) return;
    bctx.globalAlpha = Math.min(1, S.banner.t); bctx.fillStyle = HOUSE.ink; bctx.font = "bold 9px monospace"; bctx.textAlign = "center";
    bctx.fillText(S.banner.text, buf.width / 2, 40);
    bctx.globalAlpha = 1; bctx.textAlign = "left";
  }

  /* ---- CRITICAL OVERLAY — drawn on the REAL canvas AFTER the dither/blit pass, so the
   * shared C64 quantizer can never camouflage the single most important reads in the game:
   * the rival's tell icon + its matching-input hint, the tell countdown, the player's own
   * parry-pose flash, and both fighters' stagger/guard-break state. Purely render + one-shot
   * SFX side effects — resolveTellHit()/tickPlayer() remain the sole sources of truth. ----- */
  function drawTellOverlay(rctx) {
    var ai = S.ai; if (ai.staggerT > 0) return; // stagger overlay takes precedence — never both at once
    if (ai.state !== "tell" && ai.state !== "feintRecover") return;
    if (ai.state === "feintRecover") {
      var fx = ai.x * SCALE, fy = (GROUND_Y - DRAW_H - 10) * SCALE;
      rctx.save(); rctx.globalAlpha = 0.85; rctx.fillStyle = HOUSE.dim; rctx.font = "bold " + (6 * SCALE) + "px monospace"; rctx.textAlign = "center";
      rctx.fillText("FEINT", fx, fy); rctx.restore();
      return;
    }
    var icon = TELL_ICON[ai.tellType];
    var frac = clamp(ai.t / S.tellDuration, 0, 1);
    var cx = ai.x * SCALE, cy = (GROUND_Y - DRAW_H - 16) * SCALE, r = 15 * SCALE / 3;
    rctx.save();
    // countdown ring (shrinks as the tell nears resolution — the "shrinking window" read)
    rctx.beginPath(); rctx.arc(cx, cy, r + 6, -Math.PI / 2, -Math.PI / 2 + (1 - frac) * Math.PI * 2);
    rctx.strokeStyle = icon.color; rctx.lineWidth = 3; rctx.globalAlpha = 0.9; rctx.stroke();
    // icon glyph
    rctx.globalAlpha = 0.95 + pulseAlpha(14, 0, 0.05); rctx.fillStyle = icon.color;
    if (icon.shape === "triangle") { rctx.beginPath(); rctx.moveTo(cx, cy - r); rctx.lineTo(cx + r, cy + r); rctx.lineTo(cx - r, cy + r); rctx.closePath(); rctx.fill(); }
    else if (icon.shape === "diamond") { rctx.beginPath(); rctx.moveTo(cx, cy - r); rctx.lineTo(cx + r, cy); rctx.lineTo(cx, cy + r); rctx.lineTo(cx - r, cy); rctx.closePath(); rctx.fill(); }
    else { rctx.fillRect(cx - r * 0.8, cy - r * 0.8, r * 1.6, r * 1.6); }
    // matching-input hint text
    rctx.globalAlpha = 1; rctx.fillStyle = HOUSE.ink; rctx.font = "bold " + (5.2 * SCALE) + "px monospace"; rctx.textAlign = "center";
    rctx.fillText(icon.hint, cx, cy + r + 16);
    rctx.restore();
  }
  function drawParryFlashOverlay(rctx) {
    var pr = S.player.parry; if (!pr.active) return;
    var cx = S.player.x * SCALE, cy = (GROUND_Y - DRAW_H / 2) * SCALE, r = 20 * SCALE / 3;
    rctx.save();
    rctx.globalAlpha = pr.phase === "pose" ? (0.55 + pulseAlpha(16, 0.25, 0.2)) : 0.25;
    rctx.strokeStyle = pr.phase === "pose" ? HOUSE.cyan : HOUSE.dim; rctx.lineWidth = 3;
    rctx.beginPath(); rctx.arc(cx, cy, r, 0, Math.PI * 2); rctx.stroke();
    rctx.restore();
  }
  function drawStaggerOverlay(rctx, who) {
    var f = who === "player" ? S.player : S.ai; if (f.staggerT <= 0) return;
    var x = (who === "player" ? S.player.x : S.ai.x) * SCALE, y = (GROUND_Y - DRAW_H - 14) * SCALE;
    rctx.save();
    rctx.globalAlpha = 0.7 + pulseAlpha(12, 0.15, 0.15);
    rctx.strokeStyle = HOUSE.gold; rctx.lineWidth = 3;
    rctx.beginPath(); rctx.moveTo(x - 10, y); rctx.lineTo(x - 2, y + 8); rctx.lineTo(x + 4, y - 2); rctx.lineTo(x + 10, y + 10); rctx.stroke();
    rctx.fillStyle = HOUSE.ink; rctx.font = "bold " + (4 * SCALE) + "px monospace"; rctx.textAlign = "center";
    rctx.fillText("STAGGER", x, y - 8);
    rctx.restore();
  }
  function drawFeedbackOverlay(rctx) {
    if (!S.feedback) return;
    rctx.save();
    rctx.globalAlpha = clamp(S.feedback.t / 0.6, 0, 1);
    rctx.fillStyle = S.feedback.color; rctx.font = "bold " + (7 * SCALE) + "px monospace"; rctx.textAlign = "center";
    rctx.fillText(S.feedback.text, REAL_W / 2, REAL_H * 0.32);
    rctx.restore();
  }
  function drawCriticalOverlay(rctx) {
    drawTellOverlay(rctx);
    drawParryFlashOverlay(rctx);
    drawStaggerOverlay(rctx, "player");
    drawStaggerOverlay(rctx, "ai");
    drawFeedbackOverlay(rctx);
  }

  function draw() {
    var W = buf.width, H = buf.height, bctx = buf.ctx;
    buf.clear(HOUSE.void);
    drawBackdrop(bctx);
    if (S.player) {
      drawFighters(bctx);
      drawParticles(bctx);
      drawBars(bctx);
      drawBanner(bctx);
    }
    if (RV) { try { RV.pixel.ditherQuantize(bctx, 0, 0, W, H, { palette: "c64", matrix: 4, amount: 30 }); } catch (e) {} }
    buf.blit(ctx, 0, 0, REAL_W, REAL_H);
    // Critical gameplay telegraphs (tell icon + hint, parry flash, stagger state) are drawn
    // HERE, on the real full-res canvas, AFTER the dithered low-res buffer has been blit up
    // — so the shared C64 quantizer can never camouflage them (leverage-map root-cause fix).
    if (S.player) { try { drawCriticalOverlay(ctx); } catch (e) {} }
    if (flash > 0) { ctx.fillStyle = "rgba(255,255,255," + (flash * 0.4).toFixed(3) + ")"; ctx.fillRect(0, 0, REAL_W, REAL_H); }
  }

  /* ---- pause / primary action ------------------------------------------------------------ */
  function primaryAction() {
    Sound.unlock();
    if (!S || S.mode === "idle" || S.mode === "over") { startGame(); return; }
    if (S.mode === "pause") { S.mode = "play"; els.overlay.classList.add("hide"); return; }
  }
  function togglePause() {
    if (!S) return;
    if (S.mode === "play") {
      S.mode = "pause";
      els.title.textContent = "PAUSED";
      els.tag.innerHTML = "press <b>Esc</b> / any button to resume";
      els.start.textContent = "▶ RESUME";
      els.shareWrap.style.display = "none";
      els.overlay.classList.remove("hide");
    } else if (S.mode === "pause") {
      S.mode = "play";
      els.overlay.classList.add("hide");
    }
  }

  /* ---- mute toggle -------------------------------------------------------------------------- */
  (function mountMute() {
    var btn = document.getElementById("mute");
    if (!btn) {
      btn = document.createElement("button");
      btn.id = "mute"; btn.type = "button";
      btn.style.cssText = "position:fixed;top:8px;right:8px;z-index:50;width:34px;height:34px;" +
        "border-radius:8px;border:1px solid rgba(32,230,255,.4);background:rgba(11,4,32,.72);" +
        "color:#20e6ff;font-size:17px;line-height:1;cursor:pointer;padding:0;" +
        "box-shadow:0 0 10px rgba(32,230,255,.25)";
      document.body.appendChild(btn);
    }
    function render() {
      var m = Sound.isMuted();
      btn.textContent = m ? "🔇" : "🔊";
      btn.setAttribute("aria-label", m ? "Unmute sound" : "Mute sound");
      btn.setAttribute("aria-pressed", m ? "true" : "false");
    }
    btn.addEventListener("click", function () { Sound.toggle(); render(); });
    render();
  })();

  /* ---- unlock audio on the very first user gesture anywhere (autoplay policy) ------------- */
  (function () {
    var done = false;
    function go() { if (done) return; done = true; Sound.unlock(); }
    ["pointerdown", "keydown", "touchstart"].forEach(function (ev) {
      try { addEventListener(ev, go, { passive: true }); } catch (e) { addEventListener(ev, go); }
    });
  })();

  /* ---- main loop (deterministic fixed timestep; the mandatory sticky-edge-latch consumer;
   * try/catch always resolves through the REAL endGame(false), never a bare mode assignment) */
  function loop(now) {
    if (!S) return;
    try {
      var dt = (now - S.last) / 1000; S.last = now; if (dt > 0.1) dt = 0.1;
      animClock += dt;
      var input = readInput();

      if (S.mode === "play") {
        S.acc += dt * 1000;
        var guard = 0;
        while (S.acc >= STEP_MS && guard < 8) {
          S.acc -= STEP_MS;
          if (S.__injectErr) { S.__injectErr = false; throw new Error("qa-injected loop error"); }
          // Consume the sticky edge latches HERE, inside the substep that actually runs
          // gameplay — never at rAF cadence. Cleared once consumed so a single press yields
          // a single action even if this frame runs multiple substeps, and no press is lost
          // on a high-refresh display where most rAF frames run zero substeps.
          input.strikeJustPressed = pendingStrike; pendingStrike = false;
          input.kickJustPressed = pendingKick; pendingKick = false;
          input.parryJustPressed = pendingParry; pendingParry = false;
          input.throwJustPressed = pendingThrow; pendingThrow = false;
          if (input.strikeJustPressed) _inputCounts.strike++;
          if (input.kickJustPressed) _inputCounts.kick++;
          if (input.parryJustPressed) _inputCounts.parry++;
          if (input.throwJustPressed) _inputCounts.thr++;
          tickPlayer(STEP_S, input);
          tickAI(STEP_S);
          tickRound(STEP_S);
          guard++;
        }
        if (S.acc > STEP_MS * 8) S.acc = 0;
      }
      updateParticles(dt);
      draw();

      if (S.mode === "play" || S.mode === "pause") requestAnimationFrame(loop);
      else requestAnimationFrame(loopIdle);
    } catch (err) {
      emitError((err && err.message) || err, "loop");
      try { if (S && S.mode === "play") endGame(false); }
      catch (_) { try { if (S) S.mode = "over"; } catch (__) {} }
      try { requestAnimationFrame(loopIdle); } catch (_) {}
    }
  }
  function loopIdle(now) {
    if (!S) return;
    try {
      var dt = (now - S.last) / 1000; S.last = now; if (dt > 0.1) dt = 0.1;
      animClock += dt;
      updateParticles(dt);
      draw();
      if (S && S.mode === "over") requestAnimationFrame(loopIdle);
    } catch (err) { emitError((err && err.message) || err, "loopIdle"); }
  }

  /* ---- share (beat-my-tempo deep link) ------------------------------------------------------ */
  function share() {
    var pid = (Meta && Meta.pid && Meta.pid()) || localStorage.getItem("oct_pid") || ("g" + (Date.now() % 1e7));
    try { localStorage.setItem("oct_pid", pid); } catch (e) {}
    var sc = S ? S.score : 0;
    var url = location.origin + location.pathname + "?s=" + sc + "&p=" + encodeURIComponent(pid);
    emit("share_click", 1, "count", { score: sc, tier: S ? S.tier : 0 });
    var text = "I set a tempo of " + sc + " in Parry Tempo — can you beat it? ⯃";
    if (navigator.share) { navigator.share({ title: "Parry Tempo", text: text, url: url }).catch(function () {}); }
    else if (navigator.clipboard) {
      navigator.clipboard.writeText(url).then(function () {
        els.share.textContent = "✓ LINK COPIED";
        setTimeout(function () { els.share.textContent = "↗ SHARE / BEAT MY TEMPO"; }, 1500);
      }).catch(function () { prompt("Copy your challenge link:", url); });
    } else prompt("Copy your challenge link:", url);
  }

  /* ---- optional test hook (inert unless ?debug=1) — used only by the QA smoke harness ---- */
  if (/[?&]debug=1/.test(location.search)) {
    window.__PT = {
      state: function () { return S; },
      score: function () { return S ? S.score : -1; },
      lives: function () { return S ? Math.max(0, ROUND_WIN_TARGET - S.roundWinsAI) : -1; }, // "lives" == rounds remaining before match loss
      level: function () { return S ? S.tier : 0; },
      mode: function () { return S ? S.mode : null; },
      player: function () { return S ? S.player : null; },
      rival: function () { return S ? S.ai : null; },
      tell: function () { return S && S.ai ? { type: S.ai.tellType, state: S.ai.state, t: S.ai.t, dur: S.tellDuration, feinted: S.ai.feinted } : null; },
      parry: function () { return S && S.player ? S.player.parry : null; },
      inputCounts: function () { return { strike: _inputCounts.strike, kick: _inputCounts.kick, parry: _inputCounts.parry, throw: _inputCounts.thr }; },
      errorCount: function () { return _errCount; },
      lastError: function () { return _lastErr; },
      injectError: function () { if (S) S.__injectErr = true; },
      tokens: function () { return getTokens(); },
      grantTokens: function (n) { tokens(n | 0); return getTokens(); },
      start: function () { startGame(); },
      setTier: function (n) { if (S) buildMatch(Math.max(1, n | 0)); return S ? S.tier : -1; },
      forceTell: function (type) { if (S && S.ai && TELL_TYPES.indexOf(type) >= 0) { S.ai.state = "tell"; S.ai.t = 0; S.ai.tellType = type; S.ai.feinted = false; S.ai.feintRolled = true; S.ai.gbSafeCrossed = false; } return S && S.ai ? S.ai.tellType : null; },
      forceStagger: function (who) { enterStagger(who === "ai" ? "ai" : "player"); return S ? (who === "ai" ? S.ai.staggerT : S.player.staggerT) : -1; },
      addScore: function (n) { if (S) addScore(n | 0); return S ? S.score : -1; },
      tick: function (n) {
        for (var i = 0; i < (n || 1); i++) {
          if (!S || S.mode === "over") break;
          if (S.mode === "play") { tickPlayer(STEP_S, NEUTRAL_INPUT); tickAI(STEP_S); tickRound(STEP_S); }
        }
        return S ? S.mode : null;
      },
      freeze: function () { if (S) S.__frozenMode = S.mode, S.mode = "pause"; return S ? S.mode : null; },
      unfreeze: function () { if (S && S.__frozenMode) { S.mode = S.__frozenMode; S.__frozenMode = null; } return S ? S.mode : null; }
    };
  }

  /* ---- boot: idle attract-mode + deep-link challenge ------------------------------------- */
  S = { mode: "idle", last: performance.now() };
  if (rivalScore > 0) {
    els.tag.innerHTML = "a duelist set a tempo of <b style='color:" + HOUSE.cyan + "'>" + rivalScore + "</b> — can you beat it?<br>read the tell · match the counter · break their tempo";
    emit("cross_promo_click", 1, "count", { referrer: "share", rival: rival });
  }
  draw();
  requestAnimationFrame(loopIdle);
})();
