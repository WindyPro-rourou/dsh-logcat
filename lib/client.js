/**
 * dsh-logcat — browser half. Runs inside the dsh web GUI.
 *
 * Renders an Android-Studio-style Logcat panel:
 *   - sidebar entry row toggling the panel (DOM-level injection, self-healing),
 *   - device dropdown (auto-picks the first attached device / remembers the
 *     last choice), live severity + keyword filters, pause/resume, clear,
 *     copy / export .txt, auto-scroll with stick-to-bottom,
 *   - windowed rendering so a 2000-line buffer stays smooth,
 *   - WebSocket stream with automatic reconnect.
 *
 * Bundle format: `window.__ModuleLoader__.load({id, factory})` (lazy CJS) —
 * the only client bundle format the web shell materializes.
 */
window.__ModuleLoader__.load({
	id: "@windypro-rourou/dsh-logcat",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;

		const { createElement: h, memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } = require("react");
		const { createRoot } = require("react-dom/client");

		//#region styles
		const STYLE = `
/* ==== dsh-logcat · taste pass v3 (one consolidated layer) ==================
   Replaces the old base + v2-look + token-pass + taste-v2 accretion.
   · Native-DSH: every colour resolves from host --dsw-* tokens; the fallback
     is a hand-tuned light/dark pair via light-dark().
   · ONE accent: the host link / brand blue (--dsw-alias-link). Severity hues
     (V/D/I/W/E/F) are data encoding, each pair picked for WCAG AA on its
     surface - they are not decoration and never fight the accent.
   · Radius rule: controls 8px (--dsw-radius-sm), cards & modals 12px
     (--dsw-radius-md), pills 999px. No fourth radius anywhere.
   · Motion: one curve, 120ms, feedback only; everything turns off under
     prefers-reduced-motion.
   ========================================================================== */

/* sidebar entry (legacy mount) */
[data-dsh-logcat-entry] {
  display: flex; align-items: center; gap: 8px; width: 100%;
  padding: 8px 12px; margin: 2px 0; border: 0; border-radius: var(--dsw-radius-sm, 8px);
  background: transparent; color: inherit; font: inherit; cursor: pointer; text-align: left;
}
[data-dsh-logcat-entry]:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.12)); }
[data-dsh-logcat-entry][data-active] { background: var(--dsw-alias-interactive-bg-active, rgba(127,127,127,.2)); }
[data-dsh-logcat-entry] .lc-entry-icon { display: inline-flex; align-items: center; justify-content: center; width: 16px; height: 16px; flex: none; }
[data-dsh-logcat-entry] .lc-entry-label { font-size: 13px; line-height: 1.2; opacity: .92; }

/* drawer shell */
.dsh-logcat-view { position: fixed; top: 0; right: 0; bottom: 0; width: min(620px, 94vw); z-index: 999999; left: auto; }
.dsh-logcat-view[hidden] { display: none !important; }

/* token layer - declared on both shells so the drawer chrome and the native
   seat (which mounts .lc-panel alone) resolve the same vocabulary. */
.dsh-logcat-panel, .lc-panel {
  --lc-accent: var(--dsw-alias-link, light-dark(#4176e6, #7aaaff));
  --lc-accent-soft: var(--dsw-alias-interactive-bg-hover-accent, light-dark(rgba(65,118,230,.1), rgba(122,170,255,.18)));
  /* accent roles: --lc-accent paints fills/graphics (3:1 rule), --lc-accent-text
     and --lc-accent-solid are the AA-safe variants for text and filled buttons */
  --lc-accent-text: light-dark(#3a63c8, #8ab4ff);
  --lc-accent-solid: light-dark(#3a63c8, #7aaaff);
  --lc-bg: var(--dsw-alias-bg-layer-1, light-dark(#ffffff, #17181c));
  --lc-raised: var(--dsw-alias-bg-layer-2, light-dark(#f6f7f9, #1e2026));
  --lc-fg: var(--dsw-alias-label-primary, light-dark(#0f1115, #f3f4f6));
  --lc-fg-2: var(--dsw-alias-label-secondary, light-dark(#5d6167, #c7cbd0));
  --lc-dim: var(--dsw-alias-label-caption, light-dark(#85898f, #9aa0a6));
  --lc-border: var(--dsw-alias-border-l2, light-dark(rgba(15,17,21,.1), rgba(255,255,255,.11)));
  --lc-border-strong: var(--dsw-alias-border-l4, light-dark(rgba(15,17,21,.2), rgba(255,255,255,.22)));
  --lc-hover: var(--dsw-alias-interactive-bg-hover, light-dark(rgba(15,17,21,.05), rgba(255,255,255,.07)));
  --lc-error: var(--dsw-alias-state-error-primary, light-dark(#dc2626, #f25a5a));
  --lc-error-soft: var(--dsw-alias-interactive-bg-hover-danger, light-dark(rgba(220,38,38,.08), rgba(242,90,90,.13)));
  --lc-error-text: light-dark(#b91c1c, #f87171);
  --lc-warn: var(--dsw-alias-state-warn-label, light-dark(#b45309, #f7ad31));
  --lc-warn-soft: light-dark(rgba(245,158,11,.1), rgba(247,173,49,.12));
  --lc-ok: var(--dsw-alias-state-success-primary, light-dark(#16a34a, #4ed17e));
  --lc-info: var(--lc-accent-text);
  /* severity = data encoding (not decoration); AA-checked per surface */
  --lc-sev-v: light-dark(#545557, #9aa0a6);
  --lc-sev-d: light-dark(#2563eb, #60a5fa);
  --lc-sev-i: light-dark(#15803d, #4ed17e);
  --lc-sev-w: light-dark(#b45309, #f7ad31);
  --lc-sev-e: light-dark(#dc2626, #f25a5a);
  --lc-sev-f: light-dark(#9c27b0, #ba68c8);
  --lc-r: var(--dsw-radius-sm, 8px);
  --lc-r-md: var(--dsw-radius-md, 12px);
  --lc-mono: ui-monospace, "Cascadia Mono", "JetBrains Mono", Consolas, monospace;
  --lc-ease: cubic-bezier(.2, .7, .2, 1);
}
.dsh-logcat-panel {
  position: absolute; inset: 0; display: flex; flex-direction: column;
  background: var(--lc-bg);
  color: var(--lc-fg);
  border-left: 1px solid var(--lc-border);
  box-shadow: -18px 0 48px light-dark(rgba(15,23,42,.14), rgba(0,0,0,.5));
}
.dsh-logcat-resize { position: absolute; left: -6px; top: 0; bottom: 0; width: 12px; cursor: col-resize; z-index: 2; display: flex; align-items: center; justify-content: center; }
.dsh-logcat-resize::before { content: ""; width: 3px; height: 44px; border-radius: 999px; background: light-dark(rgba(15,17,21,.22), rgba(255,255,255,.28)); transition: background .15s var(--lc-ease), height .15s var(--lc-ease); }
.dsh-logcat-resize:hover::before, .dsh-logcat-resize[data-drag]::before { background: var(--lc-accent); height: 64px; }
.dsh-logcat-resize:hover, .dsh-logcat-resize[data-drag] { background: var(--lc-accent-soft); }

.lc-panel {
  /* The chrome is all flex:none, so in a short window it must be able to scroll;
     otherwise the status bar is clipped with no way to reach it. */
  overflow-y: auto;
  display: flex; flex-direction: column; height: 100%; min-height: 0;
  background: var(--lc-bg); color: var(--lc-fg);
  font-family: var(--dsw-font-family, system-ui), -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  font-size: 12.5px;
}

/* header */
.lc-header { display: flex; align-items: center; gap: 8px; padding: 10px 12px 8px; border-bottom: 1px solid var(--lc-border); flex: none; }
.lc-title { font-size: 13.5px; font-weight: 650; letter-spacing: -.01em; margin: 0; flex: none; }
.lc-version { font: 600 10px/1 var(--lc-mono); color: var(--lc-fg-2); background: var(--lc-raised); padding: 3px 6px; border-radius: 6px; font-variant-numeric: tabular-nums; flex: none; }
.lc-dot { width: 7px; height: 7px; border-radius: 50%; flex: none; }
.lc-dot.on { background: var(--lc-ok); animation: lc-pulse 2.4s var(--lc-ease) infinite; }
.lc-dot.warn { background: var(--lc-warn); box-shadow: 0 0 0 3px light-dark(rgba(245,158,11,.16), rgba(247,173,49,.18)); }
.lc-dot.off { background: var(--dsw-alias-state-idle-primary, light-dark(#85898f, #6b6e73)); box-shadow: 0 0 0 3px light-dark(rgba(127,130,135,.13), rgba(160,163,168,.13)); }
@keyframes lc-pulse { 0%, 100% { box-shadow: 0 0 0 0 light-dark(rgba(34,197,94,.5), rgba(78,209,126,.45)); } 50% { box-shadow: 0 0 0 4px transparent; } }
.lc-devstate { font-size: 11px; color: var(--lc-fg-2); flex: none; white-space: nowrap; }
.lc-select { background: var(--lc-raised); border: 1px solid var(--lc-border); border-radius: var(--lc-r); color: var(--lc-fg); font: inherit; font-size: 12px; padding: 4px 8px; min-width: 0; transition: border-color .12s var(--lc-ease); }
.lc-select:hover { border-color: var(--lc-border-strong); }
.lc-select:focus { border-color: var(--lc-accent); }
.lc-close { border: 0; background: transparent; color: var(--lc-dim); width: 26px; height: 26px; border-radius: var(--lc-r); display: inline-flex; align-items: center; justify-content: center; cursor: pointer; flex: none; transition: background .12s var(--lc-ease), color .12s var(--lc-ease); }
.lc-close:hover { background: var(--lc-hover); color: var(--lc-fg); }

/* stats strip - flat data, no pill cards */
.lc-stats { display: flex; align-items: center; gap: 5px 16px; flex-wrap: wrap; padding: 6px 14px 7px; border-bottom: 1px solid var(--lc-border); flex: none; font-size: 11px; color: var(--lc-fg-2); font-variant-numeric: tabular-nums; }
.lc-chip { display: inline-flex; align-items: center; gap: 5px; white-space: nowrap; line-height: 1.7; color: inherit; }
.lc-chip b { color: var(--lc-fg-2); font-weight: 600; }
.lc-mem-bar { display: inline-block; width: 36px; height: 4px; border-radius: 999px; background: var(--lc-raised); overflow: hidden; vertical-align: middle; }
.lc-mem-fill { display: block; height: 100%; border-radius: 999px; background: var(--lc-ok); transition: background .2s var(--lc-ease); }
.lc-mem-fill.hot { background: var(--lc-warn); }
.lc-spark { display: inline-flex; vertical-align: middle; }
.lc-spark svg { display: block; }

/* tabs */
.lc-tabs { display: flex; gap: 2px; padding: 0 10px; margin-top: 2px; border-bottom: 1px solid var(--lc-border); flex: none; }
.lc-tab { border: 0; background: transparent; color: var(--lc-fg-2); font: inherit; font-size: 12.5px; font-weight: 550; padding: 8px 11px 7px; cursor: pointer; transition: color .12s var(--lc-ease), background .12s var(--lc-ease); }
.lc-tab:hover { color: var(--lc-fg); background: var(--lc-hover); }
.lc-tab[data-on] { color: var(--lc-fg); font-weight: 650; background: var(--lc-accent-soft); box-shadow: inset 0 -2px 0 var(--lc-accent); }
.lc-tab[data-on]:hover { background: var(--lc-accent-soft); }

/* toolbar */
.lc-toolbar { display: flex; align-items: center; gap: 6px; padding: 7px 12px; border-bottom: 1px solid var(--lc-border); flex: none; flex-wrap: wrap; }
/* Form-control box model: input[type=search] defaults to border-box while
   input[type=text] is content-box, so an explicit 26px height rendered the
   package-name field 36px tall next to 26px neighbours (issue #3: "按钮重合").
   Normalise every control and give the single-line ones one shared height. */
.lc-panel input, .lc-panel select, .lc-panel button, .lc-panel textarea { box-sizing: border-box; }
.lc-panel input:not([type=checkbox]):not([type=radio]), .lc-panel select { height: 26px; padding: 0 9px; }
.lc-panel select { padding-right: 6px; }
.lc-search { flex: 1 1 140px; min-width: 120px; max-width: 320px; height: 26px; background: var(--lc-raised); border: 1px solid var(--lc-border); border-radius: var(--lc-r); color: var(--lc-fg); font: inherit; font-size: 12px; padding: 0 9px; transition: border-color .12s var(--lc-ease); }
.lc-search:hover { border-color: var(--lc-border-strong); }
.lc-search:focus { border-color: var(--lc-accent); }
.lc-search::placeholder { color: var(--lc-dim); }
.lc-levels { display: flex; gap: 1px; background: var(--lc-raised); border: 1px solid var(--lc-border); border-radius: var(--lc-r); padding: 2px; flex: none; }
.lc-level { border: 0; background: transparent; font: inherit; font-size: 10.5px; font-weight: 700; width: 24px; height: 22px; border-radius: 6px; cursor: pointer; padding: 0; transition: background .12s var(--lc-ease); }
.lc-level:hover { background: var(--lc-hover); }
.lc-level[data-on] { background: var(--lc-accent-soft); }
.lc-level.all { color: var(--lc-fg-2); }
.lc-level.v { color: var(--lc-sev-v); } .lc-level.d { color: var(--lc-sev-d); }
.lc-level.i { color: var(--lc-sev-i); } .lc-level.w { color: var(--lc-sev-w); }
.lc-level.e { color: var(--lc-sev-e); } .lc-level.f { color: var(--lc-sev-f); }

/* buttons */
.lc-btn { border: 1px solid transparent; background: transparent; color: var(--lc-fg-2); font: inherit; font-size: 12px; height: 26px; padding: 4px 10px; border-radius: var(--lc-r); cursor: pointer; transition: background .12s var(--lc-ease), color .12s var(--lc-ease); }
.lc-btn:hover { background: var(--lc-hover); color: var(--lc-fg); }
.lc-btn[data-on] { background: var(--lc-accent-soft); color: var(--lc-accent-text); }
.lc-icobtn { border: 1px solid transparent; background: transparent; color: var(--lc-fg-2); font: inherit; width: 28px; height: 26px; padding: 0; border-radius: var(--lc-r); cursor: pointer; display: inline-flex; align-items: center; justify-content: center; transition: background .12s var(--lc-ease), color .12s var(--lc-ease); }
.lc-icobtn:hover { background: var(--lc-hover); color: var(--lc-fg); }
.lc-icobtn[data-on] { background: var(--lc-accent-soft); color: var(--lc-accent); }
.lc-btn:disabled, .lc-icobtn:disabled { opacity: .45; cursor: default; }
.lc-btn:disabled:hover, .lc-icobtn:disabled:hover { background: transparent; color: var(--lc-fg-2); }
.lc-btn:active, .lc-icobtn:active, .lc-key:active, .lc-fab:active { transform: scale(.96); }
.lc-icobtn:focus-visible, .lc-btn:focus-visible, .lc-key:focus-visible, .lc-tab:focus-visible, .lc-level:focus-visible, .lc-close:focus-visible { outline: 2px solid var(--lc-accent); outline-offset: 1px; }
/* Fields used to replace the native outline with a ~10%-alpha ring, so keyboard
   focus was barely visible. Same 2px indicator as the buttons. */
.lc-select:focus-visible, .lc-search:focus-visible, .lc-screen-bar input:focus-visible, .lc-re-top input:focus-visible, .lc-re-man input:focus-visible, .lc-field input:focus-visible { outline: 2px solid var(--lc-accent); outline-offset: 1px; }

/* remote-key row */
.lc-keys { display: flex; gap: 4px; padding: 6px 12px 8px; border-bottom: 1px solid var(--lc-border); flex: none; flex-wrap: wrap; }
.lc-key { border: 1px solid transparent; background: transparent; color: var(--lc-fg-2); font: inherit; font-size: 11px; height: 24px; padding: 3px 8px; border-radius: var(--lc-r); cursor: pointer; display: inline-flex; align-items: center; gap: 4px; transition: background .12s var(--lc-ease), color .12s var(--lc-ease); }
.lc-key:hover { background: var(--lc-hover); color: var(--lc-fg); }

/* notice bars */
.lc-crashbar { display: flex; align-items: center; gap: 8px; padding: 6px 12px; background: var(--lc-error-soft); border-bottom: 1px solid light-dark(rgba(220,38,38,.26), rgba(242,90,90,.3)); flex: none; font-size: 12px; }
.lc-crashbar b { color: var(--lc-error-text); font-weight: 650; }
.lc-crashbar .lc-btn, .lc-pausedbar .lc-btn, .lc-histnote .lc-btn { height: auto; padding: 2px 8px; font-size: 11px; }
.lc-histnote { display: flex; align-items: center; gap: 8px; padding: 5px 12px; background: var(--lc-accent-soft); flex: none; font-size: 11px; color: var(--lc-accent-text); }
.lc-pausedbar { display: flex; align-items: center; gap: 8px; padding: 6px 12px; background: var(--lc-warn-soft); border-bottom: 1px solid light-dark(rgba(180,83,9,.22), rgba(247,173,49,.3)); flex: none; font-size: 12px; color: var(--lc-warn); }

/* log body */
/* min-height:0 let the chrome squeeze the log area to nothing in a short window;
   140px keeps it usable and the panel scrolls instead (see .lc-panel). */
.lc-body { flex: 1 1 auto; min-height: 140px; position: relative; overflow: hidden; }
.lc-log { position: absolute; inset: 0; overflow: auto; padding-bottom: 44px; font-family: var(--dsw-font-mono, var(--lc-mono)); font-size: 12px; line-height: 20px; font-variant-numeric: tabular-nums; }
.lc-log.compact { font-size: 11px; line-height: 15px; }
.lc-log-inner { position: relative; }
.lc-line { position: absolute; left: 0; right: 0; padding: 0 10px 0 6px; white-space: pre; overflow: hidden; text-overflow: ellipsis; cursor: default; }
.lc-line:hover { background: var(--lc-hover); }
.lc-line .ts { color: var(--lc-fg-2); opacity: .92; margin-right: 8px; }
.lc-line .pid { color: var(--lc-fg-2); opacity: .78; margin-right: 6px; }
.lc-line .lv { display: inline-block; width: 14px; text-align: center; font-weight: 700; margin-right: 6px; }
.lc-line .lv.V { color: var(--lc-sev-v); } .lc-line .lv.D { color: var(--lc-sev-d); }
.lc-line .lv.I { color: var(--lc-sev-i); } .lc-line .lv.W { color: var(--lc-sev-w); }
.lc-line .lv.E { color: var(--lc-sev-e); } .lc-line .lv.F { color: var(--lc-sev-f); }
.lc-line .tag { color: var(--lc-fg-2); font-weight: 550; margin-right: 8px; cursor: pointer; }
.lc-line .tag:hover { text-decoration: underline; text-underline-offset: 2px; }
.lc-line.cont .msg { padding-left: 44px; color: var(--lc-fg-2); }
.lc-line.lw-W { box-shadow: inset 2px 0 var(--lc-sev-w); }
.lc-line.lw-E { box-shadow: inset 2px 0 var(--lc-sev-e); }
.lc-line.lw-F { box-shadow: inset 2px 0 var(--lc-sev-f); }
.lc-line.crash { background: var(--lc-error-soft); box-shadow: inset 2px 0 var(--lc-error); }
.lc-line.crash .tag, .lc-line.crash .msg, .lc-line.crash .lv { color: var(--lc-error-text); }
.lc-line.crash .tag { font-weight: 700; }
.lc-hit { background: var(--lc-accent-soft); border-radius: 3px; color: inherit; padding: 0 1px; box-shadow: 0 1px 0 light-dark(rgba(65,118,230,.5), rgba(122,170,255,.55)); }

/* empty states */
.lc-empty { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; padding: 24px; color: var(--lc-fg-2); font-size: 12.5px; text-align: center; }
.lc-empty-icon { color: light-dark(rgba(15,17,21,.25), rgba(255,255,255,.28)); display: inline-flex; }

/* pause FAB - the one solid-accent surface */
.lc-fab { position: absolute; right: 16px; bottom: 12px; z-index: 4; border: 1px solid transparent; background: var(--lc-accent-solid); color: light-dark(#ffffff, #0f1115); font: inherit; font-size: 12px; font-weight: 650; padding: 7px 14px; border-radius: 999px; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; box-shadow: 0 6px 18px light-dark(rgba(65,118,230,.32), rgba(0,0,0,.45)); transition: filter .12s var(--lc-ease); }
.lc-fab:hover { filter: brightness(1.08); }

/* status bar */
.lc-status { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 12px; padding: 6px 14px; border-top: 1px solid var(--lc-border); flex: none; font-size: 11px; color: var(--lc-fg-2); font-variant-numeric: tabular-nums; }
.lc-status > span { white-space: nowrap; display: inline-flex; align-items: center; }
/* The update hint is long; nowrap made it overflow the drawer. */
.lc-status > span.lc-wrap { white-space: normal; min-width: 0; overflow-wrap: anywhere; }
.lc-status b { color: var(--lc-fg-2); font-weight: 600; }
.lc-status .lc-btn { height: auto; padding: 1px 7px; font-size: 10.5px; }

/* screen mirroring */
.lc-screen { position: absolute; inset: 0; display: flex; flex-direction: column; }
.lc-screen-bar { display: flex; gap: 6px; padding: 6px 12px; border-bottom: 1px solid var(--lc-border); flex: none; align-items: center; flex-wrap: wrap; font-size: 11px; color: var(--lc-fg-2); }
.lc-screen-bar input { background: var(--lc-raised); border: 1px solid var(--lc-border); border-radius: var(--lc-r); color: var(--lc-fg); font: inherit; font-size: 12px; padding: 4px 8px; }
.lc-screen-bar input:focus { border-color: var(--lc-accent); }
.lc-screen-img { flex: 1; min-height: 0; overflow: auto; display: flex; align-items: center; justify-content: center; cursor: crosshair; position: relative; padding: 14px; background: radial-gradient(120% 90% at 50% 0%, var(--lc-raised) 0%, var(--lc-bg) 100%); }
.lc-screen-img img, .lc-screen-img canvas { max-width: 100%; max-height: 100%; object-fit: contain; user-select: none; background: #000; border-radius: var(--lc-r-md); box-shadow: 0 12px 32px rgba(0,0,0,.42), 0 0 0 1px light-dark(rgba(15,17,21,.08), rgba(255,255,255,.07)); }
.lc-screen-img:fullscreen { background: #000; }
.lc-screen-badge { position: absolute; top: 18px; left: 18px; z-index: 3; font: 600 10px/1.4 var(--lc-mono); padding: 3px 9px; border-radius: 999px; background: rgba(10,12,16,.66); color: #e7ecf5; backdrop-filter: blur(8px); border: 1px solid rgba(255,255,255,.14); pointer-events: none; }
.lc-screen-badge.warn { color: #ffd479; border-color: rgba(247,173,49,.4); }
.lc-tap-ripple { position: fixed; z-index: 4; width: 30px; height: 30px; margin: -15px 0 0 -15px; border-radius: 50%; border: 1px solid var(--lc-accent); background: var(--lc-accent-soft); pointer-events: none; animation: lc-ripple .42s var(--lc-ease) forwards; }
@keyframes lc-ripple { from { transform: scale(.35); opacity: .9; } to { transform: scale(1.6); opacity: 0; } }
.lc-screen-hint { color: var(--lc-fg-2); }

/* reverse-engineering workbench */
.lc-re { position: absolute; inset: 0; display: flex; flex-direction: column; }
.lc-re-top { display: flex; gap: 6px; padding: 7px 12px; border-bottom: 1px solid var(--lc-border); flex: none; align-items: center; flex-wrap: wrap; }
.lc-re-top input, .lc-re-man input { background: var(--lc-raised); border: 1px solid var(--lc-border); border-radius: var(--lc-r); color: var(--lc-fg); font: inherit; font-size: 12px; padding: 4px 8px; }
.lc-re-top input:focus, .lc-re-man input:focus { border-color: var(--lc-accent); }
.lc-re-split { flex: 1; min-height: 0; display: flex; }
.lc-re-col { width: 42%; min-width: 0; display: flex; flex-direction: column; border-right: 1px solid var(--lc-border); }
.lc-re-col2 { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.lc-re-head { padding: 5px 10px; font-size: 10.5px; font-weight: 650; letter-spacing: .02em; color: var(--lc-fg-2); border-bottom: 1px solid var(--lc-border); flex: none; background: light-dark(rgba(15,17,21,.02), rgba(255,255,255,.025)); }
.lc-re-list { flex: 1; overflow: auto; font-family: var(--dsw-font-mono, var(--lc-mono)); font-size: 11px; }
.lc-re-row { padding: 3px 10px; cursor: pointer; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.lc-re-row:hover { background: var(--lc-hover); }
.lc-re-row[data-on] { background: var(--lc-accent-soft); }
.lc-re-dump { flex: 1; overflow: auto; padding: 8px 10px; font-family: var(--dsw-font-mono, var(--lc-mono)); font-size: 11px; line-height: 16px; white-space: pre-wrap; word-break: break-all; }
.lc-re-err { padding: 8px 10px; color: var(--lc-error); font-size: 12px; white-space: pre-wrap; }
.lc-re-man { display: flex; gap: 6px; padding: 6px 10px; align-items: center; flex-wrap: wrap; }

/* modals */
.lc-overlay { position: absolute; inset: 0; z-index: 5; background: var(--dsw-alias-bg-mask-1, light-dark(rgba(15,23,42,.3), rgba(0,0,0,.5))); display: flex; align-items: center; justify-content: center; backdrop-filter: blur(2px); }
.lc-modal { width: min(480px, 92%); max-height: 82%; display: flex; flex-direction: column; background: var(--dsw-alias-bg-layer-3, light-dark(#ffffff, #212329)); border: 1px solid var(--lc-border-strong); border-radius: var(--lc-r-md); box-shadow: 0 24px 64px light-dark(rgba(15,23,42,.22), rgba(0,0,0,.55)); overflow: hidden; }
.lc-modal-head { display: flex; align-items: center; gap: 8px; padding: 10px 14px; border-bottom: 1px solid var(--lc-border); font-weight: 650; font-size: 13px; flex: none; }
.lc-modal-head .sp { flex: 1; }
.lc-modal-body { padding: 10px 14px; overflow: auto; display: flex; flex-direction: column; gap: 8px; font-size: 12px; }
.lc-crash-item { border: 1px solid var(--lc-border); border-radius: 10px; padding: 8px 10px; cursor: pointer; transition: background .12s var(--lc-ease); }
.lc-crash-item:hover { background: var(--lc-hover); }
.lc-crash-item .t { font-weight: 650; color: var(--lc-error-text); font-size: 12px; }
.lc-crash-item .s { color: var(--lc-fg-2); margin-top: 3px; word-break: break-all; font-size: 11px; }
.lc-crash-detail { margin-top: 6px; display: flex; flex-direction: column; gap: 6px; }
.lc-crash-detail img { max-width: 100%; border-radius: var(--lc-r); border: 1px solid var(--lc-border); }
.lc-crash-detail pre { max-height: 220px; overflow: auto; background: var(--lc-raised); border-radius: var(--lc-r); padding: 8px; margin: 0; font: 11px/16px var(--lc-mono); white-space: pre-wrap; word-break: break-all; }
.lc-field { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--lc-fg-2); }
.lc-field input { background: var(--lc-raised); border: 1px solid var(--lc-border); border-radius: var(--lc-r); color: var(--lc-fg); font: inherit; font-size: 12px; padding: 5px 9px; }
.lc-field input:focus { border-color: var(--lc-accent); }
.lc-wifi-out { white-space: pre-wrap; font-family: var(--dsw-font-mono, var(--lc-mono)); font-size: 11px; background: var(--lc-raised); border-radius: var(--lc-r); padding: 8px; max-height: 120px; overflow: auto; margin: 0; }

/* scrollbars - host tokens first */
.lc-log::-webkit-scrollbar, .lc-re-list::-webkit-scrollbar, .lc-re-dump::-webkit-scrollbar, .lc-modal-body::-webkit-scrollbar, .lc-screen-img::-webkit-scrollbar { width: 10px; height: 10px; }
.lc-log::-webkit-scrollbar-track, .lc-re-list::-webkit-scrollbar-track, .lc-re-dump::-webkit-scrollbar-track, .lc-modal-body::-webkit-scrollbar-track, .lc-screen-img::-webkit-scrollbar-track { background: transparent; }
.lc-log::-webkit-scrollbar-thumb, .lc-re-list::-webkit-scrollbar-thumb, .lc-re-dump::-webkit-scrollbar-thumb, .lc-modal-body::-webkit-scrollbar-thumb, .lc-screen-img::-webkit-scrollbar-thumb { background: var(--dsw-alias-scrollbar-bg-l2, light-dark(rgba(15,17,21,.22), rgba(255,255,255,.2))); border-radius: 999px; border: 3px solid transparent; background-clip: content-box; }
.lc-log::-webkit-scrollbar-thumb:hover, .lc-re-list::-webkit-scrollbar-thumb:hover, .lc-re-dump::-webkit-scrollbar-thumb:hover, .lc-modal-body::-webkit-scrollbar-thumb:hover, .lc-screen-img::-webkit-scrollbar-thumb:hover { background: var(--dsw-alias-scrollbar-hover-l2, light-dark(rgba(15,17,21,.34), rgba(255,255,255,.32))); border-radius: 999px; border: 3px solid transparent; background-clip: content-box; }

@media (max-width: 560px) { .dsh-logcat-view { width: 100vw; } }

@media (prefers-reduced-motion: reduce) {
  .lc-dot.on { animation: none; box-shadow: 0 0 0 3px light-dark(rgba(34,197,94,.16), rgba(78,209,126,.18)); }
  .lc-tap-ripple { animation: none; opacity: 0; }
  .lc-icobtn, .lc-btn, .lc-key, .lc-tab, .lc-level, .lc-line, .lc-crash-item, .lc-fab, .lc-mem-fill, .dsh-logcat-resize::before { transition: none; }
  .lc-btn:active, .lc-icobtn:active, .lc-key:active, .lc-fab:active { transform: none; }
}
`;
		//#endregion

		//#region panel state
		/** The panel state owner the sidebar entry toggles and the view renders from. */
		class PanelController {
			constructor() {
				this.panelOpen = false;
				this.listeners = new Set();
				this._snap = { panelOpen: false };
				// Bound as instance arrow properties: useSyncExternalStore calls them
				// WITHOUT a receiver, so prototype methods would lose `this` (white
				// panel). Arrow properties also give stable references.
				this.getSnapshot = () => {
					if (this._snap.panelOpen !== this.panelOpen) this._snap = { panelOpen: this.panelOpen };
					return this._snap;
				};
				this.subscribe = (fn) => {
					this.listeners.add(fn);
					return () => { this.listeners.delete(fn); };
				};
			}
			open() { if (this.panelOpen) return; this.panelOpen = true; this.notify(); }
			close() { if (!this.panelOpen) return; this.panelOpen = false; this.notify(); }
			toggle() { if (this.panelOpen) this.close(); else this.open(); }
			notify() { for (const fn of [...this.listeners]) fn(); }
		}
		//#endregion

		//#region ws + data
		const API_BASE = "/api/dsh-logcat";
		const LEVELS = ["V", "D", "I", "W", "E", "F"];
		// adb reports raw states; the panel shows Chinese labels.
const STATE_LABEL = {
  device: "已连接",
  unauthorized: "未授权",
  offline: "离线",
  authorizing: "授权中",
  nopermissions: "无权限",
  recovery: "恢复模式",
  sideload: "刷机模式",
  bootloader: "Bootloader",
  host: "主机",
  connecting: "连接中",
};
const stateLabel = (state) => STATE_LABEL[state] ?? (state === "" || state === undefined ? "未知" : String(state));

const FILTER_TEXT = "当前过滤条件下无匹配日志";
// The events ring trims amortised: keep a little slack so a burst does not
// splice on every event.
const EVENTS_CAP = 2000;
const EVENTS_SLACK = 256;
// Single `eline` frames mutate the ring in place, so the list is published on a
// short timer instead of once per event.
const EVENTS_FLUSH_MS = 60;
// One decoder for every binary frame header (it used to be allocated per frame).
const HEADER_DECODER = new TextDecoder();
const TABS = [
  { id: "log", label: "日志" },
  { id: "screen", label: "屏幕" },
  { id: "re", label: "逆向" },
];

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// One compiled regex per term, reused by every row (highlightMsg used to
// lowercase the whole message and run indexOf per row).
const TERM_RE_CACHE = new Map();
const termRe = (t) => {
  let re = TERM_RE_CACHE.get(t);
  if (re === undefined) {
    re = new RegExp(escapeRe(t), "i");
    if (TERM_RE_CACHE.size > 200) TERM_RE_CACHE.clear();
    TERM_RE_CACHE.set(t, re);
  }
  return re;
};
const keywordRe = (keyword) => {
  const terms = keyword.trim().split(/\s+/).filter(Boolean);
  return terms.length === 0 ? null : new RegExp(terms.map(escapeRe).join("|"), "i");
};
const LEVEL_TITLES = { V: "详细", D: "调试", I: "信息", W: "警告", E: "错误", F: "致命" };
		/** H.264 screen-stream tiers: encoded size → bitrate (bps). */
		const VIDEO_TIERS = { "360x800": 1200000, "540x1200": 2500000, "720x1600": 4000000, "1080x2400": 6000000 };

		/** The Logcat panel view. */
		function LogcatPanel({ controller, embedded }) {
			const [adbPath, setAdbPath] = useState("");
			const [adbReady, setAdbReady] = useState(false);
			const [devices, setDevices] = useState([]);
			const [streaming, setStreaming] = useState([]);
			const [serial, setSerial] = useState(() => { try { return localStorage.getItem("dsh-logcat-serial") ?? ""; } catch { return ""; } });
			const [entries, setEntries] = useState([]);
			const [connected, setConnected] = useState(false);
			const [paused, setPaused] = useState(false);
			const [pendingCount, setPendingCount] = useState(0);
			const [currentPackage, setCurrentPackage] = useState("");
			const [pkgInput, setPkgInput] = useState("");
			const [installingAdb, setInstallingAdb] = useState(false);
			const [currentVersion, setCurrentVersion] = useState("");
			const [latestVersion, setLatestVersion] = useState("");
			const [updateAvailable, setUpdateAvailable] = useState(false);
			const [updateKind, setUpdateKind] = useState("");
			const [updateHint, setUpdateHint] = useState("");
			const [stats, setStats] = useState(null);
			const [level, setLevel] = useState("");
			const [keyword, setKeyword] = useState("");
			const [autoScroll, setAutoScroll] = useState(true);
			const [scrollTop, setScrollTop] = useState(0);
			const [rowDensity, setRowDensity] = useState(() => { try { return localStorage.getItem("dsh-logcat-density") === "compact" ? "compact" : "std"; } catch { return "std"; } });
			const [tab, setTab] = useState(() => { try { const t = localStorage.getItem("dsh-logcat-tab"); return t === "screen" || t === "re" ? t : "log"; } catch { return "log"; } });
			const switchTab = (t) => { setTab(t); try { localStorage.setItem("dsh-logcat-tab", t); } catch { /* private mode */ } };
			const [eventsOn, setEventsOn] = useState(false);
			// onopen must restore the events stream without re-rendering the socket effect.
			const eventsOnRef = useRef(false);
			const [eventsEntries, setEventsEntries] = useState([]);
			const [eventsStreaming, setEventsStreaming] = useState([]);
			const [lastCrash, setLastCrash] = useState(null);
			const [crashModal, setCrashModal] = useState(false);
			// null = not requested yet, "loading" / "error" are distinct from an empty list.
			const [crashState, setCrashState] = useState(null);
			const [crashList, setCrashList] = useState([]);
			const [crashOpenId, setCrashOpenId] = useState("");
			// Mirrors crashOpenId so a crash.log response can be matched to the entry
			// that is expanded when it arrives. Written synchronously by the callers
			// (an effect would lag one render behind the click).
			const crashOpenIdRef = useRef("");
			const [crashDetail, setCrashDetail] = useState(null);
			const [wifiOpen, setWifiOpen] = useState(false);
			const [wifiHost, setWifiHost] = useState("");
			const [wifiPort, setWifiPort] = useState("");
			const [wifiCode, setWifiCode] = useState("");
			const [wifiOut, setWifiOut] = useState("");
			const [historyNote, setHistoryNote] = useState("");
			const [installingApk, setInstallingApk] = useState(false);
			const [reFilter, setReFilter] = useState("");
			const [rePids, setRePids] = useState([]);
			const [rePid, setRePid] = useState(0);
			// Mirrors rePid for the dump guard (a response can arrive after a new
			// process was selected).
			const rePidRef = useRef(0);
			useEffect(() => { rePidRef.current = rePid; }, [rePid]);
			const [rePattern, setRePattern] = useState("");
			const [reResults, setReResults] = useState([]);
			const [reSearching, setReSearching] = useState(false);
			const [reDump, setReDump] = useState("");
			const [reDumpAddr, setReDumpAddr] = useState("");
			const [reError, setReError] = useState("");
			const [reMaps, setReMaps] = useState([]);
			// Distinguishes "request in flight" from "genuinely no modules".
			const [reMapsLoading, setReMapsLoading] = useState(false);
			const [reMapError, setReMapError] = useState("");
			const [reManualAddr, setReManualAddr] = useState("");
			const [reDumpLen, setReDumpLen] = useState(256);
			const [spark, setSpark] = useState({ cpu: [], mem: [], bat: [] });
			const [screenImg, setScreenImg] = useState(null);
			const [screenText, setScreenText] = useState("");
			const [screenOn, setScreenOn] = useState(false);
			const [screenFps, setScreenFps] = useState(0);
			const [screenHasFrame, setScreenHasFrame] = useState(false);
			const [hostScreenCapable, setHostScreenCapable] = useState(false);
			// null = unknown (status not fetched yet); false = the running GUI host predates the
			// H.264 engine, so the video stream cannot work until that process is restarted.
			const [hostVideoCapable, setHostVideoCapable] = useState(null);
			// serial -> { width, height, rotation }: the device's current oriented display
			// geometry, used to translate touch positions out of frame space.
			const [displays, setDisplays] = useState({});
			const [screenMode, setScreenMode] = useState(() => { try { return localStorage.getItem("dsh-logcat-screenmode-v2") === "png" ? "png" : "video"; } catch { return "video"; } });
			const [videoTier, setVideoTier] = useState(() => { try { const t = localStorage.getItem("dsh-logcat-videotier"); return t !== null && VIDEO_TIERS[t] !== undefined ? t : "540x1200"; } catch { return "540x1200"; } });
			const [videoInfo, setVideoInfo] = useState(null);
			const [ripples, setRipples] = useState([]);
			const panelOpen = useSyncExternalStore(controller.subscribe, controller.getSnapshot).panelOpen;

			const wsRef = useRef(null);
			const entriesRef = useRef([]);
			const devicesRef = useRef([]);
			const serialRef = useRef(serial);
			const pausedRef = useRef(paused);
			const pendingRef = useRef([]);
			// The paused counter is the only thing that changes per batch; publishing it at
			// most every 250 ms avoids a panel-wide re-render on every frame.
			const pendingShownRef = useRef(0);
			const pendingAtRef = useRef(0);
			const publishPending = (now = Date.now(), force = false) => {
				const n = pendingRef.current.length;
				if (!force && now - pendingAtRef.current < 250) return;
				pendingAtRef.current = now;
				if (pendingShownRef.current === n) return;
				pendingShownRef.current = n;
				setPendingCount(n);
			};
			const bodyRef = useRef(null);
			const autoScrollRef = useRef(autoScroll);
			const applyFrameRef = useRef(null);
			const eventsRef = useRef([]);
			const eventsFlushRef = useRef(null);
			/** Publish the mutated events ring at most once per flush window. */
			const scheduleEventsFlush = () => {
				if (eventsFlushRef.current !== null) return;
				eventsFlushRef.current = setTimeout(() => {
					eventsFlushRef.current = null;
					setEventsEntries(eventsRef.current.slice());
				}, EVENTS_FLUSH_MS);
			};
			useEffect(() => () => {
				if (eventsFlushRef.current !== null) clearTimeout(eventsFlushRef.current);
				eventsFlushRef.current = null;
			}, []);
			const fileInputRef = useRef(null);
			const screenWrapRef = useRef(null);
			const screenImgRef = useRef(null);
			const screenCanvasRef = useRef(null);
			const screenDragRef = useRef(null);
			const screenWantRef = useRef(false);
			const handleBinaryRef = useRef(null);
			const prevSerialRef = useRef(serial);
			const screenDecodingRef = useRef(false);
			const screenPendingRef = useRef(null);
			const screenFpsTsRef = useRef([]);
			// The fps badge and the "has a frame" flag are panel-level state; writing them
			// per frame re-rendered ~150 elements for a number that changes a few times a
			// second. Publish at most every 500 ms and skip no-op writes.
			const fpsShownRef = useRef(-1);
			const fpsAtRef = useRef(0);
			const hasFrameRef = useRef(false);
			const ctx2dRef = useRef(null);
			const decoderRef = useRef(null);
			const screenModeRef = useRef(screenMode);
			const videoTierRef = useRef(videoTier);
			const videoInfoRef = useRef(null);
			const videoFallbackTimerRef = useRef(null);
			videoInfoRef.current = videoInfo;

			useEffect(() => { serialRef.current = serial; }, [serial]);
			useEffect(() => { pausedRef.current = paused; }, [paused]);
			useEffect(() => { autoScrollRef.current = autoScroll; }, [autoScroll]);

			const pickSerial = (next) => {
			// Read the old serial first: assigning next and then reading serialRef
			// returned next, so the "events off" message below never fired.
			const prev = serialRef.current;
				try { localStorage.setItem("dsh-logcat-serial", next); } catch { /* private mode */ }
				serialRef.current = next;
				setSerial(next);
				entriesRef.current = [];
				setEntries([]);
				eventsRef.current = [];
				setEventsEntries([]);
				setHistoryNote("");
				setLastCrash(null);
				setCrashList([]);
				setCrashOpenId("");
				setCrashDetail(null);
				crashOpenIdRef.current = "";
				setReResults([]);
				setReDump("");
				setReDumpAddr("");
				setReError("");
				setReMapError("");
				setReMaps([]);
				setReMapsLoading(false);
				setRePid(0);
				// Any dump still in flight belongs to the old device.
				dumpTokenRef.current += 1;
				// The header chips and the battery figure describe the OLD device until the
				// first sample for the new one arrives (up to 2 s of the server cache).
				setStats(null);
				setSpark({ cpu: [], mem: [], bat: [] });
				requestReplay(next);
				if (eventsOn) {
					const ws = wsRef.current;
					if (ws !== null && ws.readyState === WebSocket.OPEN) {
						if (prev !== "" && prev !== next) ws.send(JSON.stringify({ type: "events", serial: prev, on: false }));
						ws.send(JSON.stringify({ type: "events", serial: next, on: true }));
					}
				}
			};

			const requestReplay = (target) => {
				const ws = wsRef.current;
				if (ws !== null && ws.readyState === WebSocket.OPEN) {
					ws.send(JSON.stringify({ type: "replay", serial: target }));
				}
			};

			const scrollToBottom = () => {
				const body = bodyRef.current;
				if (body !== null) body.scrollTop = body.scrollHeight;
			};
			// "We owe the list a scroll to the bottom." Set when a replay arrives or a
			// batch lands with auto-scroll on; applied by the effect below as soon as
			// the list actually exists and is visible.
			const wantBottomRef = useRef(false);

			const appendEntries = (incoming) => {
				const next = entriesRef.current.concat(incoming);
				let removed = 0;
				if (next.length > 5000) { removed = next.length - 5000; next.splice(0, removed); }
				entriesRef.current = next;
				setEntries(next);
				if (autoScrollRef.current) {
					wantBottomRef.current = true;
				} else if (removed > 0) {
					// Anchor the viewport: trimming old rows shifts array indexes, so
					// compensate the scroll position to keep what the user is reading
					// visually in place (no jumping while auto-scroll is off).
					const body = bodyRef.current;
					// Compact rows are 15px, not 20: the old constant drifted 5px per trimmed
					// row and the list slid away from whatever the user was reading.
					const rowH = rowDensity === "compact" ? 15 : 20;
					if (body !== null) body.scrollTop = Math.max(0, body.scrollTop - removed * rowH);
				}
			};

			/**
			 * Single funnel for live lines: the host now coalesces a burst into one
			 * `lines` frame, and the pause buffer stores entries (not frames) so the
			 * pending counter and the replay path stay correct for both shapes.
			 */
			const pushLines = (serial, incoming) => {
			  if (incoming.length === 0) return;
			  if (pausedRef.current) {
			    const pending = pendingRef.current;
			    for (const entry of incoming) pending.push({ serial, entry });
			    if (pending.length > 800) pending.splice(0, pending.length - 800);
			    publishPending();
			    return;
			  }
			  if (serial !== serialRef.current) return;
			  appendEntries(incoming);
			};

			/**
			 * Re-assert the live-screen intent. `ready` also arrives after a reconnect, and the host
			 * may have been restarted in the meantime — without this the panel would sit on a dead
			 * stream until the user happens to toggle something.
			 */
			const reassertStream = () => {
				const ws = wsRef.current;
				const target = serialRef.current;
				if (ws === null || ws.readyState !== WebSocket.OPEN || target === "" || !screenWantRef.current) return;
				const useVideo = screenModeRef.current === "video" && typeof VideoDecoder !== "undefined";
				const tier = videoTierRef.current;
				ws.send(JSON.stringify({ type: "video", serial: target, on: useVideo, size: tier, bitRate: VIDEO_TIERS[tier] ?? 2500000 }));
				ws.send(JSON.stringify({ type: "screen", serial: target, on: !useVideo }));
				setScreenOn(true);
			};

			const applyFrame = (frame) => {
				if (frame.type === "ready") {
					setAdbPath(frame.adbPath ?? "");
					setAdbReady(frame.adbPath != null && frame.adbPath !== "");
					setStreaming(frame.streaming ?? []);
					setEventsStreaming(frame.eventsStreaming ?? []);
					setDevices(frame.devices ?? []);
					devicesRef.current = frame.devices ?? [];
					if (serialRef.current === "" || !(frame.devices ?? []).some((d) => d.serial === serialRef.current)) {
						const first = (frame.devices ?? []).find((d) => d.state === "device");
						if (first !== undefined) pickSerial(first.serial);
					}
					reassertStream();
				} else if (frame.type === "devices") {
					setDevices(frame.devices ?? []);
					devicesRef.current = frame.devices ?? [];
					if (serialRef.current === "" || !(frame.devices ?? []).some((d) => d.serial === serialRef.current)) {
						const first = (frame.devices ?? []).find((d) => d.state === "device");
						if (first !== undefined) pickSerial(first.serial);
					}
				} else if (frame.type === "history") {
					if (frame.serial === serialRef.current) {
						const incoming = frame.entries ?? [];
						const have = entriesRef.current;
						if (have.length === 0) {
							// first fill (panel just opened)
							entriesRef.current = incoming;
							setEntries(incoming);
							if (autoScrollRef.current) wantBottomRef.current = true;
						} else {
							// A reconnect replay is the host buffer, which only holds the lines
							// since its own restart. Keep everything we already have and append
							// only what is genuinely new (ts is a fixed-width, sortable string).
							const last = have[have.length - 1].ts;
							const fresh = incoming.filter((e) => e.ts > last);
							if (fresh.length > 0) {
								let next = have.concat(fresh);
								if (next.length > 5000) next = next.slice(next.length - 5000);
								entriesRef.current = next;
								setEntries(next);
								if (autoScrollRef.current) wantBottomRef.current = true;
							}
						}
					}
				} else if (frame.type === "lines") {
				  // Batched delivery (server coalesces FLUSH_MS of lines into one frame).
				  pushLines(frame.serial, frame.entries ?? []);
				} else if (frame.type === "line") {
				  pushLines(frame.serial, [frame.entry]);
				} else if (frame.type === "device-state") {
					const nextDevices = devicesRef.current.map((d) => d.serial === frame.serial ? { ...d, state: frame.state } : d);
					// Write the ref too: a later device-state frame maps from it, and a stale
					// ref reverted the previous device back to its old state.
					devicesRef.current = nextDevices;
					setDevices(nextDevices);
				} else if (frame.type === "package") {
					setCurrentPackage(frame.package ?? "");
				} else if (frame.type === "elines") {
				  if (frame.serial !== serialRef.current) return;
				  const batch = frame.entries ?? [];
				  if (batch.length === 0) return;
				  const nextBatch = eventsRef.current.concat(batch);
				  if (nextBatch.length > EVENTS_CAP + EVENTS_SLACK) nextBatch.splice(0, nextBatch.length - EVENTS_CAP);
				  eventsRef.current = nextBatch;
				  setEventsEntries(nextBatch);
				} else if (frame.type === "eline") {
				  if (frame.serial !== serialRef.current) return;
				  // Mutate in place and trim amortised: concat + splice allocated and
				  // shifted a 2000-element array for every single event. The list is
				  // re-rendered from a 60 ms flush timer instead of per event, so the
				  // reference can stay the same object.
				  const next = eventsRef.current;
				  next.push(frame.entry);
				  if (next.length > EVENTS_CAP + EVENTS_SLACK) next.splice(0, next.length - EVENTS_CAP);
				  eventsRef.current = next;
				  scheduleEventsFlush();
				} else if (frame.type === "ehistory") {
					if (frame.serial === serialRef.current) {
						eventsRef.current = frame.entries ?? [];
						setEventsEntries(eventsRef.current);
					}
				} else if (frame.type === "crash") {
					setLastCrash(frame.crash ?? null);
				} else if (frame.type === "svideo-init") {
					if (frame.serial === serialRef.current) setupVideoDecoder(frame);
				} else if (frame.type === "video-state") {
					if (frame.serial !== serialRef.current) return;
					if (frame.display !== undefined && frame.display !== null) setDisplays((prev) => ({ ...prev, [frame.serial]: frame.display }));
					setVideoInfo((prev) => ({
						...(prev ?? {}),
						running: frame.running === true,
						idle: frame.idle === true,
						size: frame.size ?? prev?.size,
						bitRate: frame.bitRate ?? prev?.bitRate,
						error: frame.running === true ? (frame.error ?? prev?.error) : (frame.error ?? prev?.error ?? "视频流已停止"),
					}));
				}
			};
			applyFrameRef.current = applyFrame;

			// WebSocket lifecycle (created once; handlers read latest state through refs).
			useEffect(() => {
				let closed = false;
				let socket = null;
				let retry = 0;
				const connect = () => {
					if (closed) return;
					const scheme = window.location.protocol === "https:" ? "wss" : "ws";
					socket = new WebSocket(scheme + "://" + window.location.host + API_BASE + "/stream");
					socket.binaryType = "arraybuffer";
					wsRef.current = socket;
					socket.onopen = () => {
						retry = 0;
						setConnected(true);
						const target = serialRef.current;
						if (target !== "") socket.send(JSON.stringify({ type: "replay", serial: target }));
						if (screenWantRef.current && target !== "") {
							socket.send(JSON.stringify({ type: "screen", serial: target, on: true }));
						}
						// The host dropped every stream when the socket died: re-assert 事件 too,
						// otherwise the view waits for events that will never arrive.
						if (eventsOnRef.current && target !== "") {
							socket.send(JSON.stringify({ type: "events", serial: target, on: true }));
						}
					};
					socket.onmessage = (event) => {
						if (event.data instanceof ArrayBuffer) { handleBinaryRef.current?.(event.data); return; }
						let frame;
						try { frame = JSON.parse(event.data); } catch { return; }
						applyFrameRef.current(frame);
					};
					socket.onclose = () => {
						wsRef.current = null;
						setConnected(false);
						if (closed) return;
						retry = Math.min(retry + 1, 10);
						// +/-20% jitter so every open panel does not reconnect in lockstep
						// after a host restart.
						setTimeout(connect, 800 * retry * (0.8 + Math.random() * 0.4));
					};
					socket.onerror = () => { try { socket.close(); } catch { /* closed */ } };
				};
				connect();
				return () => {
					closed = true;
					try { socket?.close(); } catch { /* closed */ }
				};
			}, []);

			// Initial status fetch (panel may open long after the plugin loaded).
			useEffect(() => {
				fetch(API_BASE + "/status")
					.then((res) => res.json())
					.then((body) => {
						setAdbPath(body.adbPath ?? "");
						setAdbReady(body.ready === true);
						setDevices(body.devices ?? []);
						setStreaming(body.streaming ?? []);
						setEventsStreaming(body.eventsStreaming ?? []);
						setHostScreenCapable(body.screenCapable === true);
						setHostVideoCapable(body.videoCapable === true || Array.isArray(body.videoStreaming));
						setDisplays(body.displays ?? {});
						setCurrentPackage(body.currentPackage ?? "");
						setCurrentVersion(body.currentVersion ?? "");
						setLatestVersion(body.latestVersion ?? "");
						setUpdateAvailable(body.updateAvailable === true);
						setUpdateKind(body.updateKind ?? "");
						setUpdateHint(body.updateHint ?? "");
						devicesRef.current = body.devices ?? [];
						if (serialRef.current === "" || !(body.devices ?? []).some((d) => d.serial === serialRef.current)) {
							const first = (body.devices ?? []).find((d) => d.state === "device");
							if (first !== undefined) pickSerial(first.serial);
						}
					})
					.catch(() => { /* host not up yet */ });
			}, []);

			/**
			 * Self-heal the device list. The host restarts (or the device attaches)
			 * after the panel was opened, and nothing re-sends the roster until some
			 * device field changes — so a panel that started with no devices would sit
			 * on "无设备" forever. While we have nothing to show, re-read /status every
			 * 3s until a device appears.
			 */
			useEffect(() => {
				if (devices.length > 0) return undefined;
				let alive = true;
				const tick = () => {
					fetch(API_BASE + "/status")
						.then((res) => res.json())
						.then((body) => {
							if (!alive) return;
							const list = body.devices ?? [];
							if (list.length === 0) return;
							setDevices(list);
							devicesRef.current = list;
							setStreaming(body.streaming ?? []);
							setAdbPath(body.adbPath ?? "");
							setAdbReady(body.ready === true);
							const first = list.find((d) => d.state === "device");
							if (first !== undefined && serialRef.current === "") pickSerial(first.serial);
						})
						.catch(() => { /* host down; keep trying */ });
				};
				tick();
				const timer = setInterval(tick, 3000);
				return () => { alive = false; clearInterval(timer); };
			}, [devices.length]);

			// Live device stats (model / memory / cpu / battery) + sparkline history — every 2s.
			useEffect(() => {
				let alive = true;
				let timer = null;
				const push = (key, value) => {
					if (value === undefined || value === null) return;
					setSpark((prev) => {
						const arr = prev[key].concat([value]);
						if (arr.length > 90) arr.splice(0, arr.length - 90);
						return { ...prev, [key]: arr };
					});
				};
				const load = () => {
				// The drawer being closed only hides the container; this component keeps
				// running. Sampling /stats anyway costs one heavy adb shell every 2s, 24h a
				// day, for a panel nobody is looking at (issue #6 item 4).
				if (!panelOpen) return;
					const target = serialRef.current;
					if (target === "") { setStats(null); return; }
					fetch(API_BASE + "/stats?serial=" + encodeURIComponent(target))
						.then((res) => res.json())
						.then((body) => {
							if (!alive) return;
							// The device may have been switched while the sample was in flight.
							if (target !== serialRef.current) return;
							if (body?.ready === true) {
								setStats(body);
								push("cpu", cpuOf(body));
								push("mem", body.memPct);
								push("bat", body.batteryLevel);
							} else {
								setStats(null);
							}
						})
						.catch(() => { /* device offline */ });
				};
				load();
				timer = setInterval(load, 2000);
				return () => { alive = false; if (timer !== null) clearInterval(timer); };
			}, [serial, panelOpen]);

			const parseCpu = (line) => {
				if (!line) return undefined;
				const m = /([\d.]+)%cpu\s+.*?\s+([\d.]+)%idle/.exec(line);
				if (m === null) return undefined;
				const total = Number(m[1]);
				if (total <= 0) return undefined;
				return Math.round(((total - Number(m[2])) / total) * 100);
			};
			/**
			 * CPU percentage: the host derives it from a /proc/stat delta and sends
			 * `cpuPct`; `cpu` (a `top` line) is only a fallback for older hosts.
			 */
			const cpuOf = (body) => (typeof body?.cpuPct === "number" ? body.cpuPct : parseCpu(body?.cpu));
			const BATTERY_STATUS = { 1: "未知", 2: "充电中", 3: "放电", 4: "未充电", 5: "已满" };
			const mb = (kb) => kb !== undefined ? (kb / 1024 / 1024).toFixed(1) : undefined;

			// Apply a pending "scroll to the bottom" once the list is mounted AND visible.
			// Re-runs when the drawer opens, when the log tab comes back, and when new
			// entries land, so a replay that arrived while hidden is honoured on open.
			useEffect(() => {
				if (!wantBottomRef.current || !autoScrollRef.current || !panelOpen) return;
				const body = bodyRef.current;
				if (body === null) return; // VirtualLog not mounted yet — keep the flag
				body.scrollTop = body.scrollHeight;
				wantBottomRef.current = false;
			}, [entries, panelOpen, tab]);

			const filtered = useMemo(() => {
				// Fast path: the common case is "no level filter, no keyword". Filtering
				// the whole ring buffer on every batch was pure waste there.
				if (level === "" && keyword.trim() === "") return entries;
				// One regex instead of lowercasing every entry: the old path allocated a
				// copy of `raw` per row per batch (~750 KB of garbage at a full buffer).
				const re = keywordRe(keyword);
				return entries.filter((e) => {
					if (level !== "" && e.level !== "" && e.level !== level) return false;
					return re === null || re.test(e.raw);
				});
			}, [entries, level, keyword]);

			const filteredEvents = useMemo(() => {
				if (keyword.trim() === "") return eventsEntries;
				const re = keywordRe(keyword);
				if (re === null) return eventsEntries;
				return eventsEntries.filter((e) => re.test(e.raw));
			}, [eventsEntries, keyword]);

			const togglePause = () => {
				const next = !paused;
				setPaused(next);
				if (!next) {
					// Replay FIRST: clearing the ref before reading it would drop every
					// buffered line collected while paused.
					const replay = pendingRef.current.filter((f) => f.serial === serialRef.current);
					pendingRef.current = [];
					// force: the counter must be exact the moment the bar disappears
					publishPending(Date.now(), true);
					if (replay.length > 0) appendEntries(replay.map((f) => f.entry));
				}
			};

			const clearLog = () => {
				entriesRef.current = [];
				setEntries([]);
			};

			const exportLog = () => {
				const text = filtered.map((e) => e.raw).join("\n");
				const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
				const a = document.createElement("a");
				a.href = URL.createObjectURL(blob);
				a.download = "logcat-" + (serial || "all") + "-" + new Date().toISOString().replace(/[:.]/g, "-") + ".txt";
				document.body.appendChild(a);
				a.click();
				a.remove();
				setTimeout(() => URL.revokeObjectURL(a.href), 5000);
			};

			const copyLog = () => {
				const text = filtered.map((e) => e.raw).join("\n");
				if (navigator.clipboard !== undefined) {
					navigator.clipboard.writeText(text).catch(() => { /* denied */ });
				}
			};

			// Append a tag/term to the keyword filter (matches any term).
			/**
			 * Dialog behaviour for the overlay modals: move focus inside on open, keep
			 * Tab/Shift+Tab inside, restore focus to the opener on close, and handle
			 * Escape here (the window handler would otherwise close the whole drawer
			 * and leave the modal flag set).
			 */
			const useDialog = (open, onClose, panelOpen) => {
				const ref = useRef(null);
				const restoreRef = useRef(null);
				useEffect(() => {
					if (!open || !panelOpen) return undefined;
					const node = ref.current;
					if (node === null) return undefined;
					restoreRef.current = document.activeElement;
					const focusables = () => [...node.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])')].filter((el) => el.offsetParent !== null);
					const first = focusables()[0];
					if (first !== undefined) first.focus();
					const onKey = (ev) => {
						if (ev.key === "Escape") {
							ev.preventDefault();
							ev.stopPropagation();
							onClose();
							return;
						}
						if (ev.key !== "Tab") return;
						const list = focusables();
						if (list.length === 0) { ev.preventDefault(); return; }
						const idx = list.indexOf(document.activeElement);
						const next = ev.shiftKey ? (idx <= 0 ? list.length - 1 : idx - 1) : (idx === -1 || idx === list.length - 1 ? 0 : idx + 1);
						ev.preventDefault();
						list[next].focus();
					};
					// capture: run before the window handler that closes the drawer
					window.addEventListener("keydown", onKey, true);
					return () => {
						window.removeEventListener("keydown", onKey, true);
						const back = restoreRef.current;
						if (back !== null && typeof back.focus === "function" && document.body.contains(back)) back.focus();
					};
				}, [open, panelOpen, onClose]);
				return ref;
			};

			// Closing the drawer must not leave a modal "open" for the next time.
			useEffect(() => {
				if (!panelOpen) { setCrashModal(false); setWifiOpen(false); }
			}, [panelOpen]);

			const crashDialogRef = useDialog(crashModal, () => setCrashModal(false), panelOpen);
			const wifiDialogRef = useDialog(wifiOpen, () => setWifiOpen(false), panelOpen);

			const clearFilters = useCallback(() => {
				setKeyword("");
				setLevel("");
			}, []);

			const addKeyword = useCallback((term) => {
				const t = (term ?? "").trim();
				if (t === "") return;
				setKeyword((prev) => {
					const terms = prev.trim().toLowerCase().split(/\s+/).filter(Boolean);
					if (terms.includes(t.toLowerCase())) return prev;
					return prev.trim() === "" ? t : prev.trim() + " " + t;
				});
			}, []);

			// Copy one log line (double-click).
			const copyLine = useCallback((raw) => {
				if (navigator.clipboard !== undefined && raw !== "") {
					navigator.clipboard.writeText(raw).catch(() => { /* denied */ });
				}
			}, []);

			// Toggle log row density (std 20px / compact 15px, remembered).
			const toggleDensity = () => {
				setRowDensity((prev) => {
					const next = prev === "compact" ? "std" : "compact";
					try { localStorage.setItem("dsh-logcat-density", next); } catch { /* private */ }
					return next;
				});
			};

			const device = devices.find((d) => d.serial === serial);
			const deviceState = device?.state ?? "";
			const live = connected && serial !== "" && streaming.includes(serial);
			const selectedDevice = serial === "" ? undefined : devices.find((d) => d.serial === serial);

			const setPackageFilter = (pkg) => {
				const value = (pkg ?? "").trim();
				setPkgInput(value);
				fetch(API_BASE + "/package", {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify({ package: value }),
				}).catch(() => { /* host not up yet */ });
			};

			const takeScreenshot = () => {
				fetch(API_BASE + "/screenshot?serial=" + encodeURIComponent(serial))
					.then((res) => {
						if (!res.ok) throw new Error("HTTP " + res.status);
						return res.blob();
					})
					.then((blob) => {
						const a = document.createElement("a");
						a.href = URL.createObjectURL(blob);
						a.download = "logcat-shot-" + (serial || "device") + "-" + new Date().toISOString().replace(/[:.]/g, "-") + ".png";
						document.body.appendChild(a);
						a.click();
						a.remove();
						setTimeout(() => URL.revokeObjectURL(a.href), 5000);
					})
					.catch(() => { /* device offline etc. */ });
			};

			const installAdb = () => {
				setInstallingAdb(true);
				fetch(API_BASE + "/install-adb", { method: "POST" })
					.then((res) => res.json())
					.then((body) => {
						if (body?.ok !== true) {
							window.alert("adb 安装失败：" + (body?.error ?? "未知错误"));
							return;
						}
						// Refresh status so the panel picks up the freshly installed adb.
						return fetch(API_BASE + "/status")
							.then((res) => res.json())
							.then((b) => {
								setAdbPath(b.adbPath ?? "");
								setAdbReady(b.ready === true);
								setDevices(b.devices ?? []);
								setStreaming(b.streaming ?? []);
								setCurrentPackage(b.currentPackage ?? "");
							});
					})
					.catch(() => { window.alert("adb 安装失败：网络错误"); })
					.finally(() => setInstallingAdb(false));
			};

			const sendKey = (key) => {
				fetch(API_BASE + "/keyevent", {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify({ serial, key }),
				}).catch(() => { /* offline */ });
			};

			const installApkFile = (file) => {
				if (file === null || file === undefined) return;
				setInstallingApk(true);
				fetch(API_BASE + "/install-apk?serial=" + encodeURIComponent(serial), {
					method: "POST",
					body: file,
				})
					.then((res) => res.json())
					.then((body) => {
						if (body?.ok === true) window.alert("APK 安装成功：" + file.name);
						else window.alert("APK 安装失败：" + (body?.stderr || body?.error || "未知错误"));
					})
					.catch(() => window.alert("APK 安装失败：网络错误"))
					.finally(() => setInstallingApk(false));
			};

			const loadHistory = () => {
				const target = serial;
				fetch(API_BASE + "/history?serial=" + encodeURIComponent(target) + "&lines=1000")
					.then((res) => res.json())
					.then((body) => {
						// The device may have been switched while the request was in flight.
						if (target !== serialRef.current) return;
						if (body?.entries === undefined) return;
						const disk = body.entries;
						if (disk.length === 0) { setHistoryNote("磁盘上没有历史日志"); return; }
						// Only prepend what is genuinely older than what we already hold; a
						// second click used to concatenate the same disk tail again.
						const have = entriesRef.current;
						const oldest = have.length > 0 ? have[0].ts : "";
						const older = oldest === "" ? disk : disk.filter((e) => e.ts < oldest);
						if (older.length === 0) {
							setHistoryNote("磁盘历史已全部在列表中（最早 " + (disk[0]?.ts ?? "?") + "）");
							return;
						}
						const merged = older.concat(have);
						if (merged.length > 4000) merged.splice(0, merged.length - 4000);
						entriesRef.current = merged;
						setEntries(merged);
						setHistoryNote("已回溯 " + older.length + " 条磁盘历史（最早 " + (older[0]?.ts ?? "?") + "）");
						if (autoScrollRef.current) wantBottomRef.current = true;
					})
					.catch(() => { if (target === serialRef.current) setHistoryNote("历史加载失败"); });
			};

			const toggleEvents = () => {
				const next = !eventsOn;
				setEventsOn(next);
				eventsOnRef.current = next;
				const ws = wsRef.current;
				if (ws !== null && ws.readyState === WebSocket.OPEN) {
					ws.send(JSON.stringify({ type: "events", serial, on: next }));
				}
				if (!next) { eventsRef.current = []; setEventsEntries([]); }
			};

			const loadCrashes = () => {
				setCrashState("loading");
				fetch(API_BASE + "/crashes?serial=" + encodeURIComponent(serial))
					.then((res) => {
						if (!res.ok) throw new Error("HTTP " + res.status);
						return res.json();
					})
					.then((body) => { setCrashList(body?.crashes ?? []); setCrashState("ready"); })
					.catch((error) => { setCrashList([]); setCrashState("error:" + (error?.message ?? "unknown")); });
			};

			const openCrashModal = () => {
				setCrashModal(true);
				setCrashList([]);
				setCrashOpenId("");
				setCrashDetail(null);
				crashOpenIdRef.current = "";
				loadCrashes();
			};

			const toggleCrashDetail = (id) => {
				// Compare against the ref, not the state: a rapid second click would
				// otherwise read a stale closure and re-expand instead of collapsing.
				if (crashOpenIdRef.current === id) { crashOpenIdRef.current = ""; setCrashOpenId(""); setCrashDetail(null); return; }
				const targetSerial = serial;
				crashOpenIdRef.current = id;
				setCrashOpenId(id);
				setCrashDetail({ loading: true });
				fetch(API_BASE + "/crash-file?serial=" + encodeURIComponent(targetSerial) + "&id=" + encodeURIComponent(id) + "&file=crash.log")
					.then((res) => (res.ok ? res.text() : Promise.reject(new Error("HTTP " + res.status))))
					.then((text) => {
						// The user may have opened another snapshot (or closed this one, or
						// switched device) while the log was loading: never show a log that
						// does not belong to the currently expanded entry.
						if (crashOpenIdRef.current !== id || targetSerial !== serialRef.current) return;
						setCrashDetail({ log: text });
					})
					.catch((error) => {
						if (crashOpenIdRef.current !== id || targetSerial !== serialRef.current) return;
						setCrashDetail({ log: "（读取 crash.log 失败：" + (error?.message ?? "unknown") + "）" });
					});
			};

			const wifiConnect = () => {
				setWifiOut("连接中…");
				fetch(API_BASE + "/wifi-connect", {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify({ host: wifiHost, port: wifiPort, code: wifiCode }),
				})
					.then((res) => res.json())
					.then((body) => setWifiOut(body?.output ?? JSON.stringify(body)))
					.catch(() => setWifiOut("网络错误"));
			};

			const wifiDisconnect = () => {
				fetch(API_BASE + "/wifi-disconnect", {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify({ host: wifiHost, port: wifiPort }),
				})
					.then((res) => res.json())
					.then((body) => setWifiOut(body?.output ?? "已断开"))
					.catch(() => setWifiOut("网络错误"));
			};

			// RE workbench: auto-load the process list when the tab opens.
			useEffect(() => {
				if (tab === "re" && serial !== "") loadProcesses();
			}, [tab, serial]);

			const loadProcesses = () => {
				fetch(API_BASE + "/processes?serial=" + encodeURIComponent(serial) + "&filter=" + encodeURIComponent(reFilter))
					.then((res) => res.json())
					.then((body) => { setRePids(body?.processes ?? []); setReError(""); })
					.catch(() => setReError("进程列表加载失败"));
			};

			const reSearch = () => {
				if (!Number.isInteger(rePid) || rePid <= 0) { setReError("先选择进程"); return; }
				if (rePattern.trim() === "") { setReError("输入搜索内容（字符串或 hex:…）"); return; }
				setReSearching(true);
				setReError("");
				fetch(API_BASE + "/mem-search", {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify({ serial, pid: rePid, pattern: rePattern.trim(), maxResults: 50 }),
				})
					.then((res) => res.json())
					.then((body) => {
						if (body?.error) { setReError(body.error); setReResults([]); return; }
						setReResults(body?.offsets ?? []);
						if ((body?.offsets ?? []).length === 0) setReError("无匹配");
					})
					.catch(() => setReError("搜索失败"))
					.finally(() => setReSearching(false));
			};

			// od hex text -> aligned hex + ASCII columns for readability.
			const formatHexDump = (text) => {
				if (text === "") return "";
				if (/DSH_MEM_FAIL|Permission denied|No such file/i.test(text)) return text;
				const out = [];
				for (const line of text.split(/\r?\n/)) {
					const m = /^([0-9a-f]+):\s+(.*)$/.exec(line.trim());
					if (m === null) { out.push(line); continue; }
					const bytes = (m[2].match(/[0-9a-f]{2}/gi) ?? []).map((b) => Number.parseInt(b, 16));
					const ascii = bytes.map((b) => (b >= 0x20 && b < 0x7f ? String.fromCharCode(b) : ".")).join("");
					out.push(m[1].padStart(7, "0") + "  " + m[2].padEnd(48) + "  |" + ascii + "|");
				}
				return out.join("\n");
			};

			// Bumped on every dump and on every reset (device switch, new process), so a
			// response that outlives its request is discarded instead of overwriting the
			// state that replaced it.
			const dumpTokenRef = useRef(0);

			const reDumpAt = (addr, len) => {
				const hexAddr = typeof addr === "string" && addr.startsWith("0x") ? addr : "0x" + addr.toString(16);
				const length = Math.min(Math.max(Number(len ?? 256) || 256, 1), 65536);
				const targetSerial = serial;
				const targetPid = rePid;
				const token = dumpTokenRef.current + 1;
				dumpTokenRef.current = token;
				setReDumpAddr(hexAddr);
				setReDump("读取中…");
				setReError("");
				fetch(API_BASE + "/mem-dump?serial=" + encodeURIComponent(targetSerial) + "&pid=" + targetPid + "&address=" + encodeURIComponent(hexAddr) + "&length=" + length)
					.then((res) => {
						if (!res.ok) throw new Error("HTTP " + res.status);
						return res.json();
					})
					.then((body) => {
						// A newer dump, a device switch or a process change supersedes this one.
						if (dumpTokenRef.current !== token) return;
						if (targetSerial !== serialRef.current || targetPid !== rePidRef.current) return;
						if (body?.error) { setReError(body.error); setReDump(""); return; }
						setReDump(formatHexDump(body?.hex ?? ""));
					})
					.catch((error) => {
						if (dumpTokenRef.current !== token) return;
						setReDump("");
						setReError("转储失败（" + (error?.message ?? "unknown") + "）");
					});
			};

			// Load the selected process's memory-mapped modules (/proc/<pid>/maps).
			const reFetchMaps = (pid) => {
				const target = Number.isInteger(pid) ? pid : rePid;
				if (!Number.isInteger(target) || target <= 0) return;
				// Keep the previous list visible while loading; clearing it made the
				// "needs root" message flash on every process switch.
				setReMapError("");
				setReMapsLoading(true);
				fetch(API_BASE + "/maps?serial=" + encodeURIComponent(serial) + "&pid=" + target)
					.then((res) => {
						if (!res.ok) throw new Error("HTTP " + res.status);
						return res.json();
					})
					.then((body) => {
						if (body?.error) { setReMapError(body.error); setReMaps([]); return; }
						setReMaps(body?.modules ?? []);
					})
					.catch((error) => { setReMapError("模块列表加载失败（" + (error?.message ?? "unknown") + "）"); })
					.finally(() => { setReMapsLoading(false); });
			};

			const manualDump = () => {
				const addr = reManualAddr.trim().replace(/^0x/i, "");
				if (addr === "" || !/^[0-9a-fA-F]+$/.test(addr)) { setReError("地址格式：0x7a0000 或 7a0000"); return; }
				reDumpAt("0x" + addr.toLowerCase(), reDumpLen);
			};

			// Physical keyboard → device (while the Screen tab is focused and no text field is active).
			useEffect(() => {
				if (tab !== "screen" || !panelOpen || serial === "") return undefined;
				const KEYS = { Enter: 66, Backspace: 67, Escape: 4, Tab: 61, Delete: 112, ArrowUp: 19, ArrowDown: 20, ArrowLeft: 21, ArrowRight: 22, Home: 3 };
				const onKeyDown = (ev) => {
					const el = document.activeElement;
					if (el !== null && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable === true)) return;
					if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
					if (KEYS[ev.key] !== undefined) {
						ev.preventDefault();
						fetch(API_BASE + "/keyevent", {
							method: "POST",
							headers: { "content-type": "application/json" },
							body: JSON.stringify({ serial, code: KEYS[ev.key] }),
						}).catch(() => { /* offline */ });
						return;
					}
					if (ev.key.length === 1) {
						ev.preventDefault();
						// Single printable char: ASCII only (use the text box for IME/Chinese input).
						const ch = ev.key === " " ? "%s" : ev.key.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
						fetch(API_BASE + "/exec", {
							method: "POST",
							headers: { "content-type": "application/json" },
							body: JSON.stringify({ serial, command: `input text "${ch}"` }),
						}).catch(() => { /* offline */ });
					}
				};
				window.addEventListener("keydown", onKeyDown);
				return () => window.removeEventListener("keydown", onKeyDown);
			}, [tab, panelOpen, serial]);

			// Esc closes the panel — except on the Screen tab, where Esc is the device BACK key.
			useEffect(() => {
				if (!panelOpen || tab === "screen") return undefined;
				const onKey = (ev) => {
					if (ev.key !== "Escape") return;
					const el = document.activeElement;
					if (el !== null && (el.tagName === "INPUT" || el.tagName === "TEXTAREA")) {
						if (typeof el.blur === "function") el.blur();
						return;
					}
					controller.close();
				};
				window.addEventListener("keydown", onKey);
				return () => window.removeEventListener("keydown", onKey);
			}, [panelOpen, tab]);

			// Live screen stream: on while the 屏幕 tab is open, the panel is open, and a device is selected.
			// Preferred path is the H.264 stream (30fps+); the PNG screencap path is the fallback.
			useEffect(() => {
				const prev = prevSerialRef.current;
				prevSerialRef.current = serial;
				screenModeRef.current = screenMode;
				videoTierRef.current = videoTier;
				const want = tab === "screen" && serial !== "" && panelOpen;
				screenWantRef.current = want;
				const ws = wsRef.current;
				const useVideo = want && screenMode === "video" && typeof VideoDecoder !== "undefined" && hostVideoCapable !== false;
				if (ws !== null && ws.readyState === WebSocket.OPEN) {
					if (prev !== "" && prev !== serial) {
						ws.send(JSON.stringify({ type: "screen", serial: prev, on: false }));
						ws.send(JSON.stringify({ type: "video", serial: prev, on: false }));
					}
					ws.send(JSON.stringify({ type: "video", serial, on: useVideo, size: videoTier, bitRate: VIDEO_TIERS[videoTier] ?? 2500000 }));
					ws.send(JSON.stringify({ type: "screen", serial, on: want && !useVideo }));
				}
				setScreenOn(want);
				if (!want) {
					setScreenHasFrame(false);
					setVideoInfo(null);
					closeVideoDecoder();
					clearVideoFallback();
				}
				clearVideoFallback();
				if (useVideo) {
					// If no avcC init arrives in 6s, the device/browser cannot do H.264 → PNG mode.
					videoFallbackTimerRef.current = setTimeout(() => {
						videoFallbackTimerRef.current = null;
						if (videoInfoRef.current?.codec) return;
						// A stale GUI host simply ignores the `video` request. Do NOT fall back to
						// PNG mode here and do NOT persist anything: this is a host-version problem,
						// and it must heal by itself once the host is restarted.
						if (hostVideoCapable === false) {
							setVideoInfo({ error: "宿主进程仍是旧版（v" + currentVersion + "），H.264 视频流不可用 —— 重启 GUI 后刷新即恢复" });
							return;
						}
						setVideoInfo({ error: "视频流启动超时，已回退到截图模式" });
						setScreenMode("png");
						// Deliberately not persisted: an automatic fallback must never become sticky,
						// otherwise a transient failure would disable the video path forever.
					}, 6000);
				}
				// Keep the oriented display geometry fresh while the screen tab is open: touch
				// mapping depends on it and the device can rotate at any moment.
				if (!want) return;
				const displayTimer = setInterval(() => {
					fetch(API_BASE + "/status")
						.then((res) => res.json())
						.then((body) => { if (body.displays !== undefined) setDisplays(body.displays); })
						.catch(() => { /* offline */ });
				}, 4000);
				return () => {
					clearInterval(displayTimer);
					// Unmounting must not leave the fallback timer pending or the decoder
					// open: the timer would call setScreenMode on a dead component and the
					// decoder would keep holding GPU resources.
					clearVideoFallback();
					closeVideoDecoder();
				};
			}, [tab, serial, panelOpen, screenMode, videoTier, hostVideoCapable]);

			// Binary WS frames: 4-byte JSON header length + header + PNG payload.
			// Decoding goes through createImageBitmap into a canvas (no base64
			// data-URL churn per frame); only the newest pending frame is kept.
			const pumpScreenFrame = async () => {
				if (screenDecodingRef.current) return;
				screenDecodingRef.current = true;
				try {
					while (screenPendingRef.current !== null) {
						const bytes = screenPendingRef.current;
						screenPendingRef.current = null;
						const canvas = screenCanvasRef.current;
						if (canvas === null) break; // wait until the canvas mounts
						try {
							const bmp = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
							if (canvas.width !== bmp.width) canvas.width = bmp.width;
							if (canvas.height !== bmp.height) canvas.height = bmp.height;
							const c2d = canvas.getContext("2d");
							c2d.drawImage(bmp, 0, 0);
							bmp.close();
							setScreenHasFrame(true);
							const now = performance.now();
							const ts = screenFpsTsRef.current;
							ts.push(now);
							while (ts.length > 0 && now - ts[0] > 1500) ts.shift();
							setScreenFps(Math.min(Math.round(ts.length / 1.5), 120));
						} catch { /* undecodable frame — skip */ }
					}
				} finally {
					screenDecodingRef.current = false;
				}
			};

			const handleBinary = (buffer) => {
				try {
					const view = new DataView(buffer);
					const hlen = view.getUint32(0);
					const header = JSON.parse(HEADER_DECODER.decode(new Uint8Array(buffer, 4, hlen)));
					if (header.serial !== serialRef.current) return;
					const bytes = new Uint8Array(buffer, 4 + hlen);
					if (header.type === "svideo") {
						decodeVideoFrame(header, bytes);
						return;
					}
					if (header.type !== "simage") return;
					// PNG fallback path: keep only the newest pending frame.
					screenPendingRef.current = bytes;
					void pumpScreenFrame();
				} catch { /* malformed frame */ }
			};
			handleBinaryRef.current = handleBinary;

			const screenToDevice = (e) => {
				const canvas = screenCanvasRef.current;
				if (canvas === null || canvas.width <= 1) return null;
				const rect = canvas.getBoundingClientRect();
				if (rect.width <= 0 || rect.height <= 0) return null;
				const u = (e.clientX - rect.left) / rect.width;
				const v = (e.clientY - rect.top) / rect.height;
				if (u < 0 || u > 1 || v < 0 || v > 1) return null;
				// Touch coordinates live in the device's CURRENT oriented display space, which is
				// not the encoded frame space (a landscape device encodes a portrait frame unless
				// the stream size follows the rotation).
				const disp = displays[serial];
				const w = disp !== undefined && disp.width > 0 ? disp.width : canvas.width;
				const h = disp !== undefined && disp.height > 0 ? disp.height : canvas.height;
				return { x: Math.round(u * w), y: Math.round(v * h) };
			};

			const screenMouseDown = (e) => {
				if (e.button === 2) return; // right-click handled by contextmenu (back key)
				const pt = screenToDevice(e);
				if (pt === null) return;
				const now = Date.now();
				const last = screenDragRef.current;
				// double-click → two taps
				if (last !== null && last.tapOnly === true && now - last.endedAt < 320 && Math.abs(last.x - pt.x) < 48 && Math.abs(last.y - pt.y) < 48) {
					screenDragRef.current = null;
					tapAt(pt.x, pt.y);
					tapAt(pt.x, pt.y);
					return;
				}
				showRipple(e);
				screenDragRef.current = { ...pt, clientX: e.clientX, clientY: e.clientY, startedAt: now, held: false };
			};

			/** Send a tap at device coordinates. */
			const tapAt = (x, y) => {
				fetch(API_BASE + "/exec", {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify({ serial, command: `input tap ${x} ${y}` }),
				}).catch(() => { /* offline */ });
			};

			/** Send a swipe (used by drag, wheel and long-press). */
			const swipeAt = (x1, y1, x2, y2, ms) => {
				fetch(API_BASE + "/exec", {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify({ serial, command: `input swipe ${x1} ${y1} ${x2} ${y2} ${ms}` }),
				}).catch(() => { /* offline */ });
			};

			const screenMouseUp = (e) => {
				const drag = screenDragRef.current;
				screenDragRef.current = null;
				if (drag === null) return;
				const pt = screenToDevice(e);
				if (pt === null) return;
				const dx = pt.x - drag.x;
				const dy = pt.y - drag.y;
				const dist = Math.sqrt(dx * dx + dy * dy);
				const heldMs = Date.now() - (drag.startedAt ?? Date.now());
				if (dist < 24 && heldMs > 620) {
					// long press: swipe in place
					swipeAt(drag.x, drag.y, drag.x, drag.y, 800);
					screenDragRef.current = { x: pt.x, y: pt.y, tapOnly: true, endedAt: Date.now() };
					return;
				}
				if (dist < 24) {
					tapAt(drag.x, drag.y);
					screenDragRef.current = { x: pt.x, y: pt.y, tapOnly: true, endedAt: Date.now() };
					return;
				}
				swipeAt(drag.x, drag.y, pt.x, pt.y, 120);
			};

			/** Mouse wheel over the live screen → vertical swipe (natural scrolling). */
			const lastWheelRef = useRef(0);
			const screenWheel = (e) => {
				// Throttle BEFORE measuring: screenToDevice forces a layout, and wheel
				// fires at 60-120 Hz while this only forwards one gesture per 220 ms.
				const now = Date.now();
				if (now - lastWheelRef.current < 220) return;
				lastWheelRef.current = now;
				const pt = screenToDevice(e);
				if (pt === null) return;
				const step = Math.round((e.deltaY > 0 ? 1 : -1) * Math.min(Math.abs(e.deltaY), 420));
				const disp = displays[serial];
				const dh = disp !== undefined && disp.height > 0 ? disp.height : 2408;
				swipeAt(pt.x, pt.y, pt.x, Math.max(4, Math.min(dh - 12, pt.y - step)), 140);
			};

			// Keep the latest handler in a ref so the native listener is installed once
			// per mount of the wrapper.
			const screenWheelRef = useRef(null);
			screenWheelRef.current = screenWheel;

			useEffect(() => {
				const el = screenWrapRef.current;
				if (el === null) return undefined;
				const onWheel = (ev) => {
					// The mirrored screen must not scroll the page under the cursor.
					ev.preventDefault();
					screenWheelRef.current?.(ev);
				};
				el.addEventListener("wheel", onWheel, { passive: false });
				return () => el.removeEventListener("wheel", onWheel);
			}, [tab, panelOpen]);

			/** Right click → Android BACK key. */
			const screenContextMenu = (e) => {
				e.preventDefault();
				fetch(API_BASE + "/keyevent", {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify({ serial, key: "back" }),
				}).catch(() => { /* offline */ });
			};

			const sendScreenText = () => {
				const text = screenText.trim();
				if (text === "") return;
				setScreenText("");
				const safe = text.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/ /g, "%s");
				fetch(API_BASE + "/exec", {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify({ serial, command: `input text "${safe}"` }),
				}).catch(() => { /* offline */ });
			};

			/** Show a short ripple where the user tapped the live screen. */
			const showRipple = (e) => {
				const wrap = screenWrapRef.current;
				if (wrap === null) return;
				const id = Date.now() + Math.random();
				// Viewport-fixed: the ripple must sit under the cursor no matter how the canvas is
				// scaled, letterboxed or rotated inside the wrapper.
				const ripple = { id, x: e.clientX, y: e.clientY };
				setRipples((prev) => [...prev.slice(-3), ripple]);
				setTimeout(() => setRipples((prev) => prev.filter((r) => r.id !== id)), 430);
			};

			const downloadScreen = () => {
				const canvas = screenCanvasRef.current;
				if (canvas === null || canvas.width <= 1) return;
				try {
					const a = document.createElement("a");
					a.href = canvas.toDataURL("image/png");
					a.download = "screen-" + (serial || "device") + "-" + new Date().toISOString().replace(/[:.]/g, "-") + ".png";
					document.body.appendChild(a);
					a.click();
					a.remove();
				} catch { /* empty canvas */ }
			};

			const toggleScreenFullscreen = () => {
				const el = screenWrapRef.current;
				if (el === null) return;
				if (document.fullscreenElement !== null) { try { document.exitFullscreen(); } catch { /* ignored */ } return; }
				try { el.requestFullscreen?.(); } catch { /* denied */ }
			};

			// ---- H.264 path (WebCodecs): screenrecord stream → VideoDecoder → canvas ----

			/** Clear the 6 s video-fallback timer (it must never fire on a dead component). */
			const clearVideoFallback = () => {
				if (videoFallbackTimerRef.current !== null) {
					clearTimeout(videoFallbackTimerRef.current);
					videoFallbackTimerRef.current = null;
				}
			};

			const closeVideoDecoder = () => {
				const decoder = decoderRef.current;
				decoderRef.current = null;
				if (decoder !== null) { try { decoder.close(); } catch { /* already closed */ } }
			};

			/** Paint one decoded VideoFrame and update the fps readout. */
			const drawVideoFrame = (frame) => {
				try {
					const canvas = screenCanvasRef.current;
					if (canvas !== null) {
						if (canvas.width !== frame.displayWidth) canvas.width = frame.displayWidth;
						if (canvas.height !== frame.displayHeight) canvas.height = frame.displayHeight;
						// One context for the canvas, not one lookup per frame.
						if (ctx2dRef.current === null) ctx2dRef.current = canvas.getContext("2d");
						const c2d = ctx2dRef.current;
						if (c2d !== null) c2d.drawImage(frame, 0, 0, canvas.width, canvas.height);
						if (!hasFrameRef.current) { hasFrameRef.current = true; setScreenHasFrame(true); }
						const now = performance.now();
						const ts = screenFpsTsRef.current;
						ts.push(now);
						while (ts.length > 0 && now - ts[0] > 1500) ts.shift();
						if (now - fpsAtRef.current >= 500) {
							fpsAtRef.current = now;
							const fps = Math.min(Math.round(ts.length / 1.5), 120);
							if (fps !== fpsShownRef.current) { fpsShownRef.current = fps; setScreenFps(fps); }
						}
					}
				} finally {
					try { frame.close(); } catch { /* already closed */ }
				}
			};

			/** Configure a fresh VideoDecoder from the host's avcC description. */
			const setupVideoDecoder = (init) => {
				closeVideoDecoder();
				if (typeof VideoDecoder === "undefined") {
					setVideoInfo((prev) => ({ ...(prev ?? {}), error: "此浏览器不支持 WebCodecs，已回退截图模式" }));
					return;
				}
				try {
					const raw = atob(init.avcC);
					const description = new Uint8Array(raw.length);
					for (let i = 0; i < raw.length; i++) description[i] = raw.charCodeAt(i);
					const decoder = new VideoDecoder({
						output: drawVideoFrame,
						error: (err) => setVideoInfo((prev) => ({ ...(prev ?? {}), error: String(err?.message ?? err) })),
					});
					decoder.configure({ codec: init.codec, description, optimizeForLatency: true, hardwareAcceleration: "prefer-hardware" });
					decoderRef.current = decoder;
					setVideoInfo((prev) => ({ ...(prev ?? {}), codec: init.codec, size: init.size ?? prev?.size, running: true, error: undefined }));
				} catch (error) {
					setVideoInfo((prev) => ({ ...(prev ?? {}), error: String(error?.message ?? error) }));
					closeVideoDecoder();
				}
			};

			/**
			 * Ask the host to (re)send the decoder config. Frames can arrive before
			 * svideo-init (the stream started before this panel subscribed, or the
			 * socket reconnected); without a decoder they are silently dropped and the
			 * mirroring stays black. Throttled so a burst costs one request.
			 */
			const lastInitAskRef = useRef(0);
			const requestVideoInit = () => {
				const now = Date.now();
				if (now - lastInitAskRef.current < 3000) return;
				lastInitAskRef.current = now;
				const ws = wsRef.current;
				const target = serialRef.current;
				if (ws !== null && ws.readyState === WebSocket.OPEN && target !== "") {
					try { ws.send(JSON.stringify({ type: "video", serial: target, on: true })); } catch { /* closed */ }
				}
			};

			/** Feed one AVCC access unit from the host into the decoder. */
			const decodeVideoFrame = (header, bytes) => {
				const decoder = decoderRef.current;
				if (decoder === null || decoder.state !== "configured") { requestVideoInit(); return };
				// Backpressure: a stalled main thread must not let decoded VideoFrames
				// (each holds GPU memory) pile up. Dropping chunks costs artifacts until
				// the next keyframe, which is better than exhausting GPU memory.
				if (typeof decoder.decodeQueueSize === "number" && decoder.decodeQueueSize > 8) return;
				try {
					decoder.decode(new EncodedVideoChunk({
						type: header.key === true ? "key" : "delta",
						timestamp: (Number(header.ts) || Date.now()) * 1000,
						data: bytes,
					}));
				} catch { /* dropped frame */ }
			};

			return h("div", { className: "lc-panel" },
				h("div", { className: "lc-header" },
					h("h2", { className: "lc-title" }, "Logcat"),
					currentVersion !== "" ? h("span", { className: "lc-version" }, "v" + currentVersion) : null,
					h("span", { className: "lc-dot " + (live ? "on" : connected ? "warn" : "off") }),
					h("span", { className: "lc-devstate", role: "status" },
						live
							? "流中"
							: devices.length === 0
								? "无设备"
								: !connected
									? "未连接"
									: selectedDevice === undefined
										? "未选设备"
										: selectedDevice.state === "device"
											? "已连接"
											: stateLabel(selectedDevice.state)),
					h("select", {
						className: "lc-select",
						value: serial,
						onChange: (e) => pickSerial(e.target.value),
						title: "选择设备",
						"aria-label": "选择设备",
						style: { flex: 1, minWidth: 0 },
					},
						devices.length === 0
							? h("option", { value: "" }, "无设备 — 请连接并开启 USB 调试")
							: devices.map((d) =>
								h("option", { key: d.serial, value: d.serial },
									(d.model !== "" ? d.model + " · " : "") + d.serial + " [" + stateLabel(d.state) + "]"))),
					embedded === true ? null : h("button", { type: "button", className: "lc-close", onClick: () => controller.close(), title: "关闭面板" }, h(Icon, { name: "close", size: 14 })),
				),
				h("div", { className: "lc-stats" },
					stats?.model
						? h("span", { className: "lc-chip", title: "设备型号 / 系统版本" },
							stats.model + (stats.androidVersion ? " · Android " + stats.androidVersion : ""))
						: null,
					stats?.resolution
						? h("span", { className: "lc-chip", title: "屏幕分辨率" }, stats.resolution)
						: null,
					stats?.memPct !== undefined
						? h("span", { className: "lc-chip", title: "内存 " + (mb(stats.usedMemKb) ?? "?") + "G / " + (mb(stats.totalMemKb) ?? "?") + "G" },
							"内存 ",
							h("span", { className: "lc-mem-bar" },
								h("span", {
									className: "lc-mem-fill" + (stats.memPct > 85 ? " hot" : ""),
									style: { width: stats.memPct + "%" },
								})),
							" " + stats.memPct + "%")
						: null,
					spark.mem.length >= 2 ? h(Spark, { data: spark.mem, color: "var(--lc-sev-w)", width: 44, height: 14, title: "内存使用率趋势" }) : null,
					cpuOf(stats) !== undefined
						? h("span", { className: "lc-chip", title: "CPU 使用率（采样）" }, "CPU " + cpuOf(stats) + "%")
						: null,
					spark.cpu.length >= 2 ? h(Spark, { data: spark.cpu, color: "var(--lc-sev-d)", width: 44, height: 14, title: "CPU 趋势" }) : null,
					stats?.batteryLevel !== undefined
						? h("span", { className: "lc-chip", title: "电量" },
							"电量 " + stats.batteryLevel + "%" + (BATTERY_STATUS[stats.batteryStatus] !== undefined ? " · " + BATTERY_STATUS[stats.batteryStatus] : ""))
						: null,
					spark.bat.length >= 2 ? h(Spark, { data: spark.bat, color: "var(--lc-sev-i)", width: 44, height: 14, title: "电量趋势" }) : null,
					stats === null && serial !== "" && devices.length > 0
						? h("span", { className: "lc-chip" }, "正在采集设备状态…")
						: devices.length === 0
							? h("span", { className: "lc-chip" }, "无设备 — 连接后自动采集状态")
							: null,
				),
				h("div", { className: "lc-tabs", role: "tablist", "aria-label": "Logcat 视图" },
					TABS.map((t) =>
						h("button", {
							type: "button",
							className: "lc-tab",
							key: t.id,
							id: "lc-tab-" + t.id,
							role: "tab",
							"aria-selected": tab === t.id ? "true" : "false",
							"aria-controls": "lc-panel-" + t.id,
							"data-on": tab === t.id ? "" : undefined,
							onClick: () => switchTab(t.id),
						}, t.label))),
				tab === "log"
					? h("div", { className: "lc-toolbar" },
						h("div", { className: "lc-levels", role: "group", "aria-label": "日志级别" },
							h("button", {
								type: "button",
								className: "lc-level all",
								"data-on": level === "" ? "" : undefined,
								"aria-pressed": level === "" ? "true" : "false",
								"aria-label": "全部级别",
								title: "全部级别",
								onClick: () => setLevel(""),
							}, "A"),
							LEVELS.map((lv) =>
								h("button", {
									type: "button",
									key: lv,
									className: "lc-level " + lv.toLowerCase(),
									"data-on": level === lv ? "" : undefined,
									"aria-pressed": level === lv ? "true" : "false",
									"aria-label": LEVEL_TITLES[lv],
									title: LEVEL_TITLES[lv],
									onClick: () => setLevel(level === lv ? "" : lv),
								}, lv))),
						h("input", {
							className: "lc-search",
							type: "search",
							"aria-label": "关键词过滤（空格分隔表示任一命中）",
							placeholder: "关键词过滤（空格分隔 = 任一命中）…",
							title: "多个关键词用空格分隔，命中任一个即显示",
							value: keyword,
							onChange: (e) => setKeyword(e.target.value),
						}),
						h("input", {
							className: "lc-search",
							type: "text",
							placeholder: "测试包名（回车）…",
							"aria-label": "测试包名（回车应用）",
							title: "设置/清除当前测试应用包名（与 agent 的 logcat_set_package 互通）",
							value: pkgInput,
							onChange: (e) => setPkgInput(e.target.value),
							onKeyDown: (e) => { if (e.key === "Enter") setPackageFilter(pkgInput); },
							style: { maxWidth: 180 },
						}),
						h("button", { type: "button", className: "lc-btn", onClick: () => setPackageFilter(pkgInput), title: "按包名过滤日志（agent 侧 logcat_recent 同步生效）" }, "包名"),
						h("button", { type: "button", className: "lc-icobtn", onClick: takeScreenshot, title: "截取真机屏幕并下载 PNG" }, h(Icon, { name: "camera" })),
						h("button", { type: "button", className: "lc-icobtn", onClick: loadHistory, title: "从磁盘加载历史日志（重启不丢）" }, h(Icon, { name: "history" })),
						h("button", { type: "button", className: "lc-icobtn", "data-on": eventsOn ? "" : undefined, "aria-pressed": eventsOn ? "true" : "false", onClick: toggleEvents, title: "logcat -b events 事件缓冲（应用启动/崩溃/生命周期）" }, h(Icon, { name: "events" })),
						h("button", { type: "button", className: "lc-icobtn", onClick: openCrashModal, title: "崩溃自动快照历史（截图+上下文）" }, h(Icon, { name: "crash" })),
						h("button", { type: "button", className: "lc-icobtn", onClick: () => setWifiOpen(true), title: "WiFi 无线调试（adb pair + connect）" }, h(Icon, { name: "wifi" })),
						h("input", {
							ref: fileInputRef,
							type: "file",
							accept: ".apk",
							"aria-label": "选择要安装的 APK 文件",
							style: { display: "none" },
							onChange: (e) => { installApkFile(e.target.files?.[0] ?? null); e.target.value = ""; },
						}),
						h("button", { type: "button", className: "lc-icobtn", onClick: () => fileInputRef.current?.click(), title: "选择本地 APK 安装到当前设备", disabled: installingApk ? true : undefined }, h(Icon, { name: "package" })),
						h("button", { type: "button", className: "lc-icobtn", "data-on": paused ? "" : undefined, "aria-pressed": paused ? "true" : "false", onClick: togglePause, title: "暂停冻结视图（新日志缓冲） / 继续回放" },
							paused ? h(Icon, { name: "play" }) : h(Icon, { name: "pause" })),
						h("button", { type: "button", className: "lc-icobtn", onClick: clearLog, title: "清空当前视图" }, h(Icon, { name: "trash" })),
						h("button", { type: "button", className: "lc-icobtn", onClick: copyLog, title: "复制过滤后日志" }, h(Icon, { name: "copy" })),
						h("button", { type: "button", className: "lc-icobtn", onClick: exportLog, title: "导出过滤后日志 .txt" }, h(Icon, { name: "download" })),
						h("button", {
							type: "button",
							className: "lc-icobtn",
							"data-on": autoScroll ? "" : undefined,
							"aria-pressed": autoScroll ? "true" : "false",
							title: "新日志自动滚到底部",
							onClick: () => setAutoScroll(!autoScroll),
						}, h(Icon, { name: "pin" })),
					)
					: null,
				tab === "log" || tab === "screen"
					? h("div", { className: "lc-keys" },
						[["home", "home", "Home"], ["back", "back", "返回"], ["recents", "grid", "最近"], ["wakeup", "sun", "唤醒"], ["power", "power", "电源"], ["volume_up", "volumeUp", ""], ["volume_down", "volumeDown", ""]].map(([key, icon, label]) =>
							h("button", { key, type: "button", className: "lc-key", title: "发送按键 " + key, onClick: () => sendKey(key) }, h(Icon, { name: icon, size: 14 }), label)))
					: null,
				lastCrash !== null
					? h("div", { className: "lc-crashbar", role: "alert" },
						h("b", null, "崩溃捕获 [" + lastCrash.kind + "] " + (lastCrash.ts ?? "")),
						h("span", { style: { flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, lastCrash.summary ?? ""),
						lastCrash.hasScreenshot ? h("span", { style: { color: "var(--lc-error)", fontSize: 11 } }, "已存截图") : null,
						h("button", { type: "button", className: "lc-btn", onClick: openCrashModal }, "查看"),
						h("button", { type: "button", className: "lc-btn", onClick: () => setLastCrash(null) }, "忽略"),
					)
					: null,
				historyNote !== ""
					? h("div", { className: "lc-histnote", role: "status" },
						h("span", { style: { flex: 1 } }, historyNote),
						h("button", { type: "button", className: "lc-btn", onClick: () => setHistoryNote("") }, "关闭"),
					)
					: null,
				paused && tab === "log" && !eventsOn
					? h("div", { className: "lc-pausedbar", role: "status" },
						// The counter changes on every batch; announcing it would flood a screen
						// reader, so only the frozen state is live and the count is hidden from AT.
						h("span", { style: { flex: 1 } },
							h(Icon, { name: "pause", size: 14 }),
							h("span", null, "已暂停 — 新日志缓冲中，列表已冻结"),
							h("span", { "aria-hidden": "true" }, "（" + pendingCount + " 条）")),
						h("button", { type: "button", className: "lc-btn", onClick: togglePause, title: "恢复实时，回放缓冲日志" }, "继续"),
					)
					: null,
				h("div", {
					className: "lc-body",
					ref: bodyRef,
					role: "tabpanel",
					id: "lc-panel-" + tab,
					"aria-labelledby": "lc-tab-" + tab,
				},
					tab === "re"
						? h("div", { className: "lc-re" },							h("div", { className: "lc-re-top" },
								h("input", { "aria-label": "进程过滤", placeholder: "进程过滤…", value: reFilter, onChange: (e) => setReFilter(e.target.value), onKeyDown: (e) => { if (e.key === "Enter") loadProcesses(); }, style: { width: 120 } }),
								h("button", { type: "button", className: "lc-btn", onClick: loadProcesses }, "进程"),
								h("input", { "aria-label": "内存搜索模式（文本或 hex:）", placeholder: "搜索: hello 或 hex:48656c6c6f", value: rePattern, onChange: (e) => setRePattern(e.target.value), onKeyDown: (e) => { if (e.key === "Enter") reSearch(); }, style: { flex: 1, minWidth: 140 } }),
								h("button", { type: "button", className: "lc-btn", onClick: reSearch, disabled: reSearching ? true : undefined }, reSearching ? "搜索中…" : "内存搜索"),
							),
							h("div", { className: "lc-re-split" },
								h("div", { className: "lc-re-col" },
									h("div", { className: "lc-re-head" }, "进程 (" + rePids.length + ")"),
									h("div", { className: "lc-re-list" },
										rePids.length === 0
											? h("div", { className: "lc-re-row", title: "点击「进程」或等待自动加载" }, "(尚未加载 — 点击「进程」刷新)")
											: rePids.map((p) =>
											h("div", {
									key: p.pid,
									className: "lc-re-row",
									"data-on": rePid === p.pid ? "" : undefined,
									"aria-current": rePid === p.pid ? "true" : undefined,
									role: "button",
									tabIndex: 0,
									title: (p.user ?? "") + " " + p.name,
									onClick: () => { dumpTokenRef.current += 1; setRePid(p.pid); setReResults([]); setReDump(""); setReError(""); reFetchMaps(p.pid); },
									onKeyDown: (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); dumpTokenRef.current += 1; setRePid(p.pid); setReResults([]); setReDump(""); setReError(""); reFetchMaps(p.pid); } },
								},
												p.pid + "  " + p.name)))),
								h("div", { className: "lc-re-col2" },
									h("div", { className: "lc-re-head" }, "模块 / so 库 (" + reMaps.length + ")" + (reMapsLoading ? " — 正在读取…" : " — 点击转储基址")),
									h("div", { className: "lc-re-list" },
										reMapError !== ""
											? h("div", { className: "lc-re-row", style: { color: "var(--lc-error)" } }, reMapError)
											: reMaps.length === 0
												? h("div", { className: "lc-re-row" }, reMapsLoading ? "正在读取模块列表…" : "(无模块 — 普通设备无法读取其他应用 maps，需 root)")
												: reMaps.map((mo) =>
													h("div", {
											key: mo.path,
											className: "lc-re-row",
											role: "button",
											tabIndex: 0,
											title: mo.path + " [" + mo.perms + "]",
											onClick: () => reDumpAt(mo.base, 256),
											onKeyDown: (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); reDumpAt(mo.base, 256); } },
										},
														(mo.path.split("/").pop() ?? mo.path) + "  @" + mo.base + "  " + mo.perms))),
									h("div", { className: "lc-re-head" }, "匹配地址（点击转储 256B）" + (reResults.length > 0 ? " · " + reResults.length : "")),
									h("div", { className: "lc-re-list" },
										reResults.map((o) =>
											h("div", {
													key: o,
													className: "lc-re-row",
													"data-on": reDumpAddr === "0x" + o.toString(16) ? "" : undefined,
													"aria-current": reDumpAddr === "0x" + o.toString(16) ? "true" : undefined,
													role: "button",
													tabIndex: 0,
													title: "0x" + o.toString(16),
													onClick: () => reDumpAt(o),
													onKeyDown: (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); reDumpAt(o); } },
												},
												"0x" + o.toString(16)))),
									h("div", { className: "lc-re-head" }, "手动转储"),
									h("div", { className: "lc-re-man" },
										h("input", { "aria-label": "手动转储地址", placeholder: "地址 0x7a0000…", value: reManualAddr, onChange: (e) => setReManualAddr(e.target.value), onKeyDown: (e) => { if (e.key === "Enter") manualDump(); }, style: { flex: 1, minWidth: 120 } }),
										h("select", { className: "lc-select", "aria-label": "转储长度（字节）", value: String(reDumpLen), onChange: (e) => setReDumpLen(Number(e.target.value)) },
											[128, 256, 1024, 4096].map((n) => h("option", { key: n, value: String(n) }, n + "B"))),
										h("button", { type: "button", className: "lc-btn", onClick: manualDump }, "转储"),
									),
									reDump !== ""
										? h("div", { className: "lc-re-head" }, "转储 " + reDumpAddr + " · " + reDumpLen + "B")
										: null,
									reDump !== "" ? h("div", { className: "lc-re-dump" }, reDump) : null,
									reError !== "" ? h("div", { className: "lc-re-err" }, reError) : null,
								),
							),
						)
						: tab === "screen"
							? h("div", { className: "lc-screen" },
								h("div", { className: "lc-screen-bar" },
									h("span", { className: "lc-dot " + (screenOn ? (videoInfo?.error === undefined && videoInfo?.idle !== true ? "on" : "warn") : "off") }),
									h("span", { title: videoInfo?.error ?? undefined },
										hostVideoCapable === false ? "宿主版本过旧"
											: screenOn
												? (screenMode === "video"
													? "流畅 " + screenFps + "fps · " + (videoInfo?.size ?? videoTier)
													: "高清 " + screenFps + "fps · " + (videoInfo?.size ?? "PNG"))
												: "投屏未开启"),
									h("select", {
										className: "lc-select",
										value: screenMode,
										onChange: (e) => { const m = e.target.value; setScreenMode(m); try { localStorage.setItem("dsh-logcat-screenmode-v2", m); } catch { /* private */ } },
										title: "流畅=H.264 视频流（30fps+）；高清=PNG 截图（静帧清晰）",
										"aria-label": "投屏模式（流畅 H.264 / 高清 PNG）",
										style: { padding: "2px 6px" },
									},
										h("option", { value: "video" }, "流畅"),
										h("option", { value: "png" }, "高清")),
									h("select", {
										className: "lc-select",
										value: videoTier,
										onChange: (e) => { const t = e.target.value; setVideoTier(t); try { localStorage.setItem("dsh-logcat-videotier", t); } catch { /* private */ } },
										title: "投屏分辨率档位（越低越省带宽/CPU）",
										"aria-label": "投屏分辨率档位",
										style: { padding: "2px 6px" },
									},
										Object.keys(VIDEO_TIERS).map((t) => h("option", { key: t, value: t }, t))),
									h("input", { "aria-label": "发送到设备的文字", placeholder: "输入文字后回车发送…", value: screenText, onChange: (e) => setScreenText(e.target.value), onKeyDown: (e) => { if (e.key === "Enter") sendScreenText(); }, style: { flex: 1, minWidth: 120 } }),
									h("button", { type: "button", className: "lc-btn", onClick: () => sendKey("wakeup"), title: "唤醒设备屏幕（等效按电源键点亮）" }, "唤醒"),
									h("button", { type: "button", className: "lc-btn", onClick: downloadScreen, title: "下载当前帧 PNG" }, "下载"),
									h("button", { type: "button", className: "lc-btn", onClick: toggleScreenFullscreen, title: "全屏查看（Esc 退出）" }, h(Icon, { name: "expand", size: 14 })),
								),
								hostVideoCapable === false
									? h("div", { className: "lc-empty" },
										h("span", { className: "lc-empty-icon" }, h(Icon, { name: "crash", size: 26 })),
										h("span", null, "运行中的 GUI 宿主版本过旧 —— 重启 GUI（dsh web）后刷新，投屏才会生效"))
									: h("div", {
										className: "lc-screen-img",
										ref: screenWrapRef,
										onMouseDown: screenMouseDown,
										onMouseUp: screenMouseUp,
										onMouseLeave: screenMouseUp,
										// onWheel is passive in React 18, so preventDefault cannot stop the
										// wrapper from scrolling; a native { passive: false } listener can.
										onContextMenu: screenContextMenu,
									},
										h("canvas", { ref: screenCanvasRef, width: 540, height: 1200 }),
										screenOn
											? h("div", { className: "lc-screen-badge" + (videoInfo?.error !== undefined && videoInfo?.error !== null ? " warn" : videoInfo?.idle === true ? " warn" : "") },
												(videoInfo?.idle === true ? "设备休眠 · 点「唤醒」" : (screenMode === "video" ? "H.264" : "PNG") + " · " + screenFps + "fps · " + (videoInfo?.size ?? videoTier))
												+ (videoInfo?.error ? " · " + videoInfo.error : ""))
											: null,
										ripples.map((r) => h("span", { key: r.id, className: "lc-tap-ripple", style: { left: r.x, top: r.y } })),
										!screenHasFrame
											? h("div", { className: "lc-empty" },
												h("span", { className: "lc-empty-icon" }, h(Icon, { name: "plug", size: 26 })),
												h("span", null, devices.length === 0 ? "连接设备并开启 USB 调试后自动开始投屏" : "正在建立投屏流…"))
											: null,
									),
							)
							: eventsOn
							? (filteredEvents.length === 0
								? h("div", { className: "lc-empty" },
									h("span", null, !eventsStreaming.includes(serial)
										? "events 事件缓冲（尚未开启流）"
										: eventsEntries.length > 0
											? FILTER_TEXT + "（缓冲 " + eventsEntries.length + " 条）"
											: "events 事件缓冲（已开启流，等待事件…）"))
								: h(VirtualLog, { entries: filteredEvents, scrollTop, onScrollTop: setScrollTop, bodyRef, keyword, onTagClick: addKeyword, onLineDblClick: copyLine, rowDensity }))
							: (filtered.length === 0
								? h("div", { className: "lc-empty" },
									h("span", { className: "lc-empty-icon" }, h(Icon, { name: paused ? "pause" : devices.length === 0 ? "plug" : "file", size: 26 })),
									h("span", null, paused
										? "已暂停（" + entries.length + " 条已缓冲）"
										: devices.length === 0
											? "连接设备并开启 USB 调试后自动开始…"
											: entries.length > 0
												? FILTER_TEXT + "（缓冲 " + entries.length + " 行）"
												: "暂无日志"),
									// A filter that hides everything needs a way out.
									!paused && devices.length > 0 && entries.length > 0
										? h("button", { type: "button", className: "lc-btn", onClick: clearFilters }, "清空过滤条件")
										: null)
								: h(VirtualLog, { entries: filtered, scrollTop, onScrollTop: setScrollTop, bodyRef, keyword, onTagClick: addKeyword, onLineDblClick: copyLine, rowDensity })),
					tab === "log" && !eventsOn && live && !paused
						? h("button", { type: "button", className: "lc-fab", onClick: togglePause, title: "暂停：冻结当前视图（新日志进入缓冲）" }, h(Icon, { name: "pause", size: 14 }), "暂停")
						: null,
				),
				crashModal
					? h("div", { className: "lc-overlay", onClick: () => setCrashModal(false) },
						h("div", {
							className: "lc-modal",
							ref: crashDialogRef,
							role: "dialog",
							"aria-modal": "true",
							"aria-labelledby": "lc-crash-dialog-title",
							onClick: (e) => e.stopPropagation(),
						},
							h("div", { className: "lc-modal-head" },
								h("span", { id: "lc-crash-dialog-title" }, "崩溃快照历史"),
								h("span", { className: "sp" }),
								h("button", { type: "button", className: "lc-btn", onClick: () => setCrashModal(false) }, "关闭"),
							),
							h("div", { className: "lc-modal-body" },
								crashState === "loading"
									? h("span", null, "加载中…")
									: typeof crashState === "string" && crashState.startsWith("error:")
										? h("div", { style: { display: "flex", flexDirection: "column", gap: 8, alignItems: "flex-start" } },
											h("span", { style: { color: "var(--lc-error)" } }, "崩溃快照列表加载失败（" + crashState.slice(6) + "）"),
											h("button", { type: "button", className: "lc-btn", onClick: loadCrashes }, "重试"))
										: crashList.length === 0
											? h("span", null, "暂无崩溃快照")
											: crashList.map((c) =>
										h("div", {
												key: c.id,
												className: "lc-crash-item",
												role: "button",
												tabIndex: 0,
												"aria-expanded": crashOpenId === c.id ? "true" : "false",
												onClick: () => toggleCrashDetail(c.id),
												onKeyDown: (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); toggleCrashDetail(c.id); } },
											},
											h("div", { className: "t" }, c.ts + "  [" + c.kind + "]", c.hasScreenshot ? h(Icon, { name: "camera", size: 12 }) : null),
											h("div", { className: "s" }, c.summary),
											crashOpenId === c.id && crashDetail !== null
												? h("div", { className: "lc-crash-detail" },
													c.hasScreenshot
														? h("img", { src: API_BASE + "/crash-file?serial=" + encodeURIComponent(serial) + "&id=" + encodeURIComponent(c.id) + "&file=screenshot.png", alt: "崩溃截图" })
														: null,
													h("pre", null, crashDetail.log ?? (crashDetail.loading === true ? "加载中…" : "")))
												: null,
										))),
						),
					)
					: null,
				wifiOpen
					? h("div", { className: "lc-overlay", onClick: () => setWifiOpen(false) },
						h("div", {
							className: "lc-modal",
							ref: wifiDialogRef,
							role: "dialog",
							"aria-modal": "true",
							"aria-labelledby": "lc-wifi-dialog-title",
							onClick: (e) => e.stopPropagation(),
						},
							h("div", { className: "lc-modal-head" },
								h("span", { id: "lc-wifi-dialog-title" }, "WiFi 无线调试"),
								h("span", { className: "sp" }),
								h("button", { type: "button", className: "lc-btn", onClick: () => setWifiOpen(false) }, "关闭"),
							),
							h("div", { className: "lc-modal-body" },
								h("div", { className: "lc-field" },
									h("span", null, "设备 IP（手机「无线调试」页面可查）"),
									h("input", { "aria-label": "设备 IP 地址", placeholder: "192.168.1.100", value: wifiHost, onChange: (e) => setWifiHost(e.target.value) }),
								),
								h("div", { className: "lc-field" },
									h("span", null, "端口（adb connect 端口）"),
									h("input", { "aria-label": "adb connect 端口", placeholder: "5555", value: wifiPort, onChange: (e) => setWifiPort(e.target.value) }),
								),
								h("div", { className: "lc-field" },
									h("span", null, "配对码（Android 11+ 「使用配对码配对」；留空则直接 connect）"),
									h("input", { "aria-label": "配对码（Android 11+）", placeholder: "123456", value: wifiCode, onChange: (e) => setWifiCode(e.target.value) }),
								),
								h("div", { style: { display: "flex", gap: 6 } },
									h("button", { type: "button", className: "lc-btn", onClick: wifiConnect }, "配对并连接"),
									h("button", { type: "button", className: "lc-btn", onClick: wifiDisconnect }, "断开"),
								),
								wifiOut !== "" ? h("pre", { className: "lc-wifi-out" }, wifiOut) : null,
							),
						),
					)
					: null,
				h("div", { className: "lc-status" },
					h("span", null,
						h("b", null, adbReady ? "adb 就绪" : "未找到 adb"),
						h("span", { title: adbPath || undefined }, " · " + (adbPath !== "" ? (adbPath || "—").split(/[\\/]/).pop() : "—")),
						!adbReady
							? h("button", {
								type: "button",
								className: "lc-btn",
								style: { marginLeft: 8, padding: "2px 8px" },
								title: "从 Google 官方下载 platform-tools 到 ~/.dsh/adb 并接入（约 10MB）",
								onClick: installAdb,
							}, installingAdb ? "安装中…" : "一键安装 adb")
							: null),
					h("span", null, "设备 " + devices.length + " · 在线 " + devices.filter((d) => d.state === "device").length),
					h("span", null, "显示 " + filtered.length + " / 缓冲 " + entries.length + " 行"),
					h("span", { title: "插件版本" }, "v" + (currentVersion || "?")),
					updateAvailable === true
						? h("span", { className: "lc-wrap", style: { color: updateKind === "preview" ? "var(--lc-info)" : "var(--lc-warn)" } },
							h("b", null, updateHint || "有新版本"),
							updateKind === "preview" ? "（preview 尝鲜版）" : "（dsh plugin --profile web update 后重启 GUI）")
						: null,
					currentPackage !== ""
						? h("span", { title: "当前测试应用包名（agent 通过 logcat_set_package 设置）" }, "测试: " + currentPackage)
						: null,
					deviceState === "unauthorized"
						? h("span", { style: { color: "var(--lc-error)" } }, "设备未授权 — 请在手机上点击“允许 USB 调试”")
						: null,
					h("button", { type: "button", className: "lc-btn", style: { padding: "1px 6px", marginLeft: "auto" }, onClick: toggleDensity, title: "日志行密度（标准 20px / 紧凑 15px）" },
						rowDensity === "compact" ? "密集" : "标准"),
				),
			);
		}

		/** Tiny SVG sparkline for sampled stats (cpu / memory / battery). */
		function Spark({ data, color, width, height, title }) {
			const min = Math.min(...data);
			const max = Math.max(...data);
			const span = Math.max(max - min, 1);
			const points = data.map((v, i) => {
				const x = (i / Math.max(data.length - 1, 1)) * (width - 2) + 1;
				const y = (height - 2) - ((v - min) / span) * (height - 4) + 1;
				return x.toFixed(1) + "," + y.toFixed(1);
			}).join(" ");
			return h("span", { className: "lc-spark", title },
				h("svg", { width, height, viewBox: "0 0 " + width + " " + height },
					h("polyline", { points, fill: "none", style: { stroke: color, strokeWidth: 1.5, strokeLinejoin: "round", strokeLinecap: "round" } }),
				),
			);
		}

		/** Split `text` on keyword hits; render hit ranges as <mark>. */
		function highlightMsg(text, terms) {
			if (terms.length === 0 || text === "") return text;
			// A single case-insensitive regex finds the first hit per term without
			// allocating a lowercased copy of every row.
			const ranges = [];
			for (const t of terms) {
				const m = termRe(t).exec(text);
				if (m !== null) ranges.push([m.index, m.index + t.length]);
			}
			if (ranges.length === 0) return text;
			ranges.sort((a, b) => a[0] - b[0]);
			const parts = [];
			let pos = 0;
			for (const [s, e] of ranges) {
				if (s < pos) continue; // overlapping hits: keep the first
				if (s > pos) parts.push(text.slice(pos, s));
				parts.push(h("mark", { className: "lc-hit", key: s }, text.slice(s, e)));
				pos = e;
			}
			if (pos < text.length) parts.push(text.slice(pos));
			return parts;
		}

		/** Windowed log list: fixed rows, only the visible slice is rendered. */
		/** Crash rows: the host precomputes the flag; the regex is a fallback. */
		// Cache on the entry: the regex used to run for every rendered non-crash row
		// (the `||` only short-circuits for crash rows, so the common case always paid).
		const isCrash = (e) => {
			if (e.crash === true) return true;
			if (e._crash !== undefined) return e._crash;
			const v = /FATAL EXCEPTION|ANR in /.test(e.raw) || (e.tag === "AndroidRuntime" && e.level === "F");
			e._crash = v;
			return v;
		};

		/**
		 * One log row, memoised. A batch append leaves every earlier row identical
		 * (same entry object, same index), so React skips them and only the newly
		 * visible rows do any work.
		 */
		const LogRow = memo(function LogRow({ entry, index, rowHeight, terms, onTagClick, onLineDblClick, total }) {
		  const level = entry.level !== "" ? entry.level : " ";
		  return h("div", {
		    className: "lc-line" + (entry.cont === true ? " cont" : "") + (isCrash(entry) ? " crash" : "") + (level !== " " ? " lw-" + level : ""),
		    style: { top: index * rowHeight },
		    // Rows are virtualised: only ~40 exist, so declare the real position.
		    role: "listitem",
		    "aria-posinset": index + 1,
		    "aria-setsize": total ?? -1,
		    title: entry.raw + "\n（点 tag 过滤 · 双击复制该行）",
		    onDoubleClick: () => { if (onLineDblClick) onLineDblClick(entry.raw); },
		  },
		    entry.ts !== "" ? h("span", { className: "ts" }, entry.ts) : null,
		    entry.pid > 0 ? h("span", { className: "pid" }, entry.pid + "-" + entry.tid) : null,
		    entry.level !== "" ? h("span", { className: "lv " + level }, level) : null,
		    entry.tag !== "" ? h("span", {
		    className: "tag",
		    title: "按此 tag 过滤",
		    role: "button",
		    tabIndex: 0,
		    onClick: (ev) => { ev.stopPropagation(); if (onTagClick) onTagClick(entry.tag); },
		    onKeyDown: (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); ev.stopPropagation(); if (onTagClick) onTagClick(entry.tag); } },
		  }, entry.tag) : null,
		    h("span", { className: "msg" }, highlightMsg(entry.msg !== "" ? entry.msg : entry.raw, terms)),
		  );
		});

		function VirtualLog({ entries, scrollTop, onScrollTop, bodyRef, keyword, onTagClick, onLineDblClick, rowDensity }) {
			const ROW = rowDensity === "compact" ? 15 : 20;
			// Parse the keyword once per render and hand the array down: the row
			// component used to re-split it for every visible row.
			const terms = useMemo(() => (keyword ?? "").trim().toLowerCase().split(/\s+/).filter(Boolean), [keyword]);

			// The measured height lives in state so a resize re-renders with a fresh
			// window; the observer itself is created once (it used to be rebuilt on
			// every batch because the effect depended on entries.length).
			const [height, setHeight] = useState(0);

			useEffect(() => {
				const body = bodyRef.current;
				if (body === null) return undefined;
				const apply = () => {
					const h = body.clientHeight;
					setHeight((prev) => (prev === h ? prev : h));
				};
				apply();
				if (typeof ResizeObserver === "undefined") return undefined;
				const observer = new ResizeObserver(apply);
				observer.observe(body);
				return () => observer.disconnect();
			}, []);

			useEffect(() => {
				// Switching tabs unmounts VirtualLog, so the fresh <div> starts at
				// scrollTop=0 while the state still holds the old offset; put the DOM
				// back where the state says it is before anything is measured.
				const body = bodyRef.current;
				if (body !== null && Math.abs(body.scrollTop - scrollTop) > 1) body.scrollTop = scrollTop;
			}, [scrollTop, entries.length, ROW]);

			// Derived during render from the CURRENT props, so a resize while scrolled
			// (or while paused) can never compute the window from a stale offset.
			const viewport = {
				top: Math.max(0, Math.floor(scrollTop / ROW) - 8),
				bottom: Math.min(entries.length, Math.ceil((scrollTop + (height || 400)) / ROW) + 8),
			};

			const rows = [];
			for (let i = viewport.top; i < viewport.bottom && i < entries.length; i++) {
			  rows.push(h(LogRow, {
			    key: i,
			    entry: entries[i],
			    index: i,
			    total: entries.length,
			    rowHeight: ROW,
			    terms,
			    onTagClick,
			    onLineDblClick,
			  }));
			}

			return h("div",
				{
					className: "lc-log" + (rowDensity === "compact" ? " compact" : ""),
					ref: bodyRef,
					role: "log",
					"aria-label": "日志列表（" + entries.length + " 行）",
					// aria-live off: the region is a readable list, not an announcer — a live
					// log would read every batch aloud.
					"aria-live": "off",
					// A keyboard user needs a focusable scroll target; Chromium only offers
					// one heuristically for overflowing containers.
					tabIndex: 0,
					onScroll: (e) => { onScrollTop(e.target.scrollTop); },
					onKeyDown: (e) => {
						const el = e.currentTarget;
						const page = el.clientHeight || 400;
						if (e.key === "ArrowDown") { e.preventDefault(); el.scrollTop += ROW * 3; }
						else if (e.key === "ArrowUp") { e.preventDefault(); el.scrollTop -= ROW * 3; }
						else if (e.key === "PageDown") { e.preventDefault(); el.scrollTop += page; }
						else if (e.key === "PageUp") { e.preventDefault(); el.scrollTop -= page; }
						else if (e.key === "Home") { e.preventDefault(); el.scrollTop = 0; }
						else if (e.key === "End") { e.preventDefault(); el.scrollTop = el.scrollHeight; }
					},
				},
				h("div", { className: "lc-log-inner", role: "list", style: { height: entries.length * ROW } }, rows),
			);
		}
		//#endregion

		//#region DOM mounts
		const ICON = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.2" aria-hidden="true"><rect x="3" y="1.5" width="10" height="13" rx="2"/><path d="M6.5 4.5h3M6.5 7h3M6.5 9.5h1.5" stroke-linecap="round"/><circle cx="8" cy="12" r="0.9" fill="currentColor" stroke="none"/></svg>';

		function sidebarRoot() {
			const column = document.querySelector('[data-pane="sidebar"], [class*="sidebarCol"]');
			if (column === null) return undefined;
			const logoOwner = column.querySelector('[class*="logoRow"]')?.parentElement;
			return logoOwner ?? (column.firstElementChild ?? undefined);
		}

		function newSessionButton(root) {
			const nested = root.querySelector('button[class*="newSession"]');
			if (nested !== null) return nested;
			for (const child of root.children) {
				if (child.tagName === "BUTTON") return child;
			}
			return undefined;
		}

		function createEntry(controller) {
			const entry = document.createElement("button");
			entry.type = "button";
			entry.dataset.dshLogcatEntry = "";
			entry.setAttribute("aria-label", "Logcat 实机调试");
			entry.setAttribute("title", "Logcat 实机调试（自动连接 adb 设备）");
			entry.innerHTML = '<span class="lc-entry-icon">' + ICON + '</span><span class="lc-entry-label">Logcat</span>';
			entry.addEventListener("click", () => { controller.toggle(); });
			return entry;
		}

		function placeEntry(root, entry) {
			const button = newSessionButton(root);
			if (button === undefined) return false;
			if (entry.parentElement !== root) {
				const row = button.closest('[class*="logoRow"]');
				const base = (row !== null && row.parentElement === root) ? row : button;
				const family = Array.from(root.children).filter(
					(el) => el instanceof HTMLElement && el.matches("[data-dsh-taskboard-entry], [data-dsh-ssh-entry], [data-dsh-logcat-entry]"),
				);
				const anchor = family.length > 0 ? family[family.length - 1].nextElementSibling : base.nextElementSibling;
				root.insertBefore(entry, anchor);
			}
			return true;
		}

		function mountSidebarEntry(controller) {
			const entry = createEntry(controller);
			let root;
			let placed = false;
			let rootObserver;

			const tryPlace = () => {
				if (root !== undefined && !root.isConnected) {
					rootObserver?.disconnect();
					root = undefined;
					placed = false;
				}
				if (placed) {
					if (document.body.contains(entry)) return;
					rootObserver?.disconnect();
					root = undefined;
					placed = false;
				}
				root ??= sidebarRoot();
				if (root === undefined) {
					// The sidebar is not there yet (the host is still booting): keep watching
					// the body until it appears.
					startWaiting();
					return;
				}
				placed = placeEntry(root, entry);
				if (placed) {
					// The wait observer is no longer needed once the entry is placed.
					stopWaiting();
					// Once placed, the sidebar subtree is enough for re-placement, but a
					// detached subtree stops delivering mutations. Keep ONE body observer and
					// gate it on a cheap containment check, so a host-wide DOM mutation batch
					// (streaming chat, etc.) costs a property read instead of a tryPlace().
					rootObserver = new MutationObserver(() => {
						if (root === undefined || !root.isConnected || !root.contains(entry)) {
							rootObserver?.disconnect();
							rootObserver = null;
							root = undefined;
							placed = false;
							tryPlace();
						}
					});
					rootObserver.observe(document.body, { childList: true, subtree: true });
				}
			};

			let waitObserver = null;
			// function declarations: tryPlace() below calls these, so they must hoist.
			function startWaiting() {
				if (waitObserver !== null) return;
				waitObserver = new MutationObserver(() => { tryPlace(); });
				waitObserver.observe(document.body, { childList: true, subtree: true });
			}
			function stopWaiting() {
				if (waitObserver === null) return;
				waitObserver.disconnect();
				waitObserver = null;
			}

			const syncActive = () => {
				if (controller.getSnapshot().panelOpen) entry.dataset.active = "true";
				else delete entry.dataset.active;
			};
			const unsubscribe = controller.subscribe(syncActive);
			syncActive();
			tryPlace();

			return () => {
				stopWaiting();
				rootObserver?.disconnect();
				unsubscribe();
				entry.remove();
			};
		}

		function mountPanel(controller) {
			let root;
			let container;
			let handle;
			let drag = null;

			const MIN_WIDTH = 320;
			const DEFAULT_WIDTH = 620;
			const readWidth = () => {
				try {
					const w = Number(localStorage.getItem("dsh-logcat-width"));
					if (Number.isFinite(w) && w >= MIN_WIDTH && w <= window.innerWidth - 40) return w;
				} catch { /* private mode */ }
				return Math.min(DEFAULT_WIDTH, Math.max(MIN_WIDTH, window.innerWidth - 80));
			};

			const onMove = (e) => {
				if (drag === null || container === undefined) return;
				const width = Math.max(MIN_WIDTH, Math.min(window.innerWidth - 40, drag.startWidth + (drag.startX - e.clientX)));
				container.style.width = width + "px";
			};
			const onUp = () => {
				if (drag === null) return;
				handle?.removeAttribute("data-drag");
				try {
					const w = container.style.width.replace("px", "");
					localStorage.setItem("dsh-logcat-width", w);
				} catch { /* private mode */ }
				window.removeEventListener("mousemove", onMove);
				window.removeEventListener("mouseup", onUp);
				drag = null;
			};
			const onDown = (e) => {
				e.preventDefault();
				if (drag !== null) return;
				// double-click on the handle resets to the default width
				const now = Date.now();
				if (now - (handle?._lastClick ?? 0) < 350) {
					handle._lastClick = 0;
					container.style.width = Math.min(DEFAULT_WIDTH, Math.max(MIN_WIDTH, window.innerWidth - 80)) + "px";
					try { localStorage.setItem("dsh-logcat-width", String(Math.min(DEFAULT_WIDTH, Math.max(MIN_WIDTH, window.innerWidth - 80)))); } catch { /* private */ }
					return;
				}
				handle._lastClick = now;
				drag = { startX: e.clientX, startWidth: container.getBoundingClientRect().width };
				handle?.setAttribute("data-drag", "");
				window.addEventListener("mousemove", onMove);
				window.addEventListener("mouseup", onUp);
			};

			const ensure = () => {
				if (container !== undefined && container.isConnected) return;
				root?.unmount();
				root = undefined;
				container?.remove();
				handle = undefined;
				// Wrapper keeps the resize handle OUTSIDE the React root — createRoot clears
				// the container's children on render, which used to delete the handle.
				container = document.createElement("div");
				container.dataset.dshLogcatView = "";
				container.className = "dsh-logcat-view";
				// Critical layout inline (does NOT depend on the injected <style>, which a
				// host DOM rewrite can drop) — placement must survive any style loss.
				container.style.cssText += "position:fixed;top:0;right:0;bottom:0;left:auto;z-index:999999;";
				// An inline width beats the @media (max-width: 560px) { width: 100vw } rule,
				// which clamped the drawer to innerWidth - 40 on a phone-sized window.
				container.style.width = window.innerWidth <= 560 ? "100vw" : readWidth() + "px";
				container.hidden = true; // side-drawer: hidden until the sidebar entry is clicked
				handle = document.createElement("div");
				handle.className = "dsh-logcat-resize";
				handle.title = "拖拽调整宽度（双击重置；键盘 ←/→ 调整，Shift 加大步长，Home 重置）";
				handle.setAttribute("role", "separator");
				handle.setAttribute("aria-orientation", "vertical");
				handle.setAttribute("aria-label", "调整面板宽度");
				handle.tabIndex = 0;
				handle.addEventListener("mousedown", onDown);
				handle.addEventListener("keydown", (ev) => {
					if (container === undefined) return;
					const cur = container.getBoundingClientRect().width;
					const max = window.innerWidth - 40;
					const step = ev.shiftKey ? 64 : 16;
					const reset = Math.min(DEFAULT_WIDTH, Math.max(MIN_WIDTH, window.innerWidth - 80));
					let next = null;
					if (ev.key === "ArrowLeft") next = Math.min(max, cur + step);   // handle is on the left edge
					else if (ev.key === "ArrowRight") next = Math.max(MIN_WIDTH, cur - step);
					else if (ev.key === "Home" || ev.key === "Enter") next = reset;
					if (next === null) return;
					ev.preventDefault();
					container.style.width = next + "px";
					try { localStorage.setItem("dsh-logcat-width", String(Math.round(next))); } catch { /* private */ }
				});
				container.appendChild(handle);
				const panel = document.createElement("div");
				panel.className = "dsh-logcat-panel";
				panel.style.cssText += "position:absolute;inset:0;display:flex;flex-direction:column;";
				container.appendChild(panel);
				document.body.appendChild(container);
				root = createRoot(panel);
				root.render(h(LogcatPanel, { controller }));
			};

			// The drawer lives on <body>, which never gets rebuilt — mount once.
			ensure();

			const applyOpen = () => {
				if (container !== undefined) container.hidden = !controller.getSnapshot().panelOpen;
			};
			const unsubscribe = controller.subscribe(applyOpen);
			applyOpen();

			return () => {
				window.removeEventListener("mousemove", onMove);
				window.removeEventListener("mouseup", onUp);
				unsubscribe();
				root?.unmount();
				root = undefined;
				container?.remove();
				container = undefined;
				handle = undefined;
			};
		}
		//#endregion

		//#region entry
		//#region icons
		/**
		 * Minimal geometric glyphs on one 24px grid, stroked with currentColor —
		 * deliberately dependency-free (the client bundle may only require shell
		 * seeds), so the panel ships its own small, consistent icon set instead of
		 * emoji or an external icon package.
		 */
		const ICONS = {
			camera: '<path d="M4 8.8h3.2L8.7 6.4h6.6l1.5 2.4H20v9.2H4z"/><circle cx="12" cy="13" r="3.1"/>',
			history: '<path d="M4.4 12a7.6 7.6 0 1 1 2.2 5.4"/><path d="M4 4.6v3.2h3.2"/><path d="M12 8.4V12l2.6 1.8"/>',
			events: '<path d="M4 6.5h16M4 12h16M4 17.5h10"/>',
			crash: '<path d="M12 4 20.5 19H3.5z"/><path d="M12 9.5v4.2"/><path d="M12 16.6h.01"/>',
			wifi: '<path d="M4 9.2a12 12 0 0 1 16 0"/><path d="M7 12.6a8 8 0 0 1 10 0"/><path d="M10 16a4 4 0 0 1 4 0"/><path d="M12 19h.01"/>',
			package: '<path d="M12 3.4 20 7.8v8.4L12 20.6 4 16.2V7.8z"/><path d="M4 7.8 12 12l8-4.2"/><path d="M12 12v8.6"/>',
			pause: '<path d="M9.2 6v12M14.8 6v12"/>',
			play: '<path d="M8.4 5.4 18.6 12 8.4 18.6z"/>',
			trash: '<path d="M5 7h14"/><path d="M10 7V5h4v2"/><path d="M6.6 7l1 13h8.8l1-13"/><path d="M10.5 10.5v6M13.5 10.5v6"/>',
			copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M15 5.5H5.5V15"/>',
			download: '<path d="M12 4v11"/><path d="M7.6 10.8 12 15.2l4.4-4.4"/><path d="M5 19h14"/>',
			pin: '<path d="M12 3.6c2.9 0 4.8 2 4.8 4.4 0 2.9-2.4 4.8-3.4 7.6h-2.8C9.6 12.8 7.2 10.9 7.2 8 7.2 5.6 9.1 3.6 12 3.6z"/><path d="M12 15.6V20.4"/>',
			expand: '<path d="M9.5 4.5H4.5v5"/><path d="M14.5 4.5h5v5"/><path d="M14.5 19.5h5v-5"/><path d="M9.5 19.5h-5v-5"/>',
			home: '<path d="M4.5 11 12 4.6 19.5 11v8.4h-15z"/><path d="M10 19.4v-4.6h4v4.6"/>',
			back: '<path d="M14.6 5.6 8.2 12l6.4 6.4"/>',
			grid: '<rect x="4.5" y="4.5" width="6" height="6" rx="1.4"/><rect x="13.5" y="4.5" width="6" height="6" rx="1.4"/><rect x="4.5" y="13.5" width="6" height="6" rx="1.4"/><rect x="13.5" y="13.5" width="6" height="6" rx="1.4"/>',
			sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3.4v2.2M12 18.4v2.2M4.6 12H6.8M17.2 12h2.2M6.8 6.8l1.6 1.6M15.6 15.6l1.6 1.6M17.2 6.8l-1.6 1.6M8.4 15.6l-1.6 1.6"/>',
			power: '<path d="M12 4v8"/><path d="M7.6 7.2a7 7 0 1 0 8.8 0"/>',
			volumeUp: '<path d="M4.5 9.8h3l4-3v10.4l-4-3h-3z"/><path d="M15 9.6a3.6 3.6 0 0 1 0 4.8"/><path d="M17.6 7.6a6.8 6.8 0 0 1 0 8.8"/>',
			volumeDown: '<path d="M4.5 9.8h3l4-3v10.4l-4-3h-3z"/><path d="M15 10.4a3 3 0 0 1 0 3.2"/>',
			plug: '<path d="M9.5 3.6v4.8M14.5 3.6v4.8"/><path d="M6.4 8.4h11.2v2.6a5.6 5.6 0 0 1-11.2 0z"/><path d="M12 16.6v3.8"/>',
			file: '<path d="M6.6 3.6h7.2l4 4v12.8H6.6z"/><path d="M13.8 3.6v4h4"/><path d="M9.4 12.4h5.2M9.4 15.6h5.2"/>',
			close: '<path d="M6.4 6.4 17.6 17.6M17.6 6.4 6.4 17.6"/>',
			search: '<circle cx="11" cy="11" r="5.6"/><path d="M15.2 15.2 19.4 19.4"/>',
		};

		/** One glyph from the set above, at the requested square edge. */
		function Icon({ name, size = 16 }) {
			const body = ICONS[name];
			if (body === undefined) return null;
			return h("svg", {
				width: size,
				height: size,
				viewBox: "0 0 24 24",
				fill: "none",
				stroke: "currentColor",
				strokeWidth: 1.7,
				strokeLinecap: "round",
				strokeLinejoin: "round",
				"aria-hidden": true,
				dangerouslySetInnerHTML: { __html: body },
			});
		}
		//#endregion

		//#region dsh 0.2 native integration
		/** The glyph the left sidebar shows for this panel. */
		function SidebarLogcatIcon({ size = 16 }) {
			return h(Icon, { name: "file", size: size ?? 16 });
		}

		/**
		 * Register the panel as a first-class 0.2 surface: the central `main` panel
		 * (selected by the sidebar entry id) plus its `sidebar.panellist` row.
		 * @returns whether the host accepted the native seats synchronously — when
		 * it did, the legacy drawer is not mounted at all.
		 */
		function registerNative(ctx, makePanel) {
			if (ctx?.slots === undefined || typeof ctx.slots.inject !== "function") return false;
			let active = false;
			try {
				ctx.slots.inject("main", () => {
					active = true;
					return ctx.slots.register({ name: "main", key: "logcat" }, makePanel);
				});
				ctx.slots.inject("sidebar.panellist", () => ctx.slots.register(
					{ name: "sidebar.panellist", id: "logcat", order: 100, label: "Logcat" },
					SidebarLogcatIcon,
				));
			} catch (error) {
				console.warn("[dsh-logcat] native slot registration unavailable:", error);
				return false;
			}
			return active;
		}
		//#endregion

		/** Required services (fiber inject waiting — the runtime must be up first). */
		const inject = ["slots"];

		/**
		 * Mount the Logcat panel.
		 * @param ctx - client root context.
		 */
		function apply(ctx) {
			const style = document.createElement("style");
			style.textContent = STYLE;
			style.dataset.dshLogcatStyle = "";
			document.head.appendChild(style);
			// Self-heal: if the host (or another plugin) rewrites <head> and drops our
			// style element, re-append it so the panel keeps its themed appearance.
			const styleGuard = new MutationObserver(() => {
				if (!document.head.contains(style)) document.head.appendChild(style);
			});
			styleGuard.observe(document.head, { childList: true });

			const controller = new PanelController();
			const legacy = [];
			const mountLegacy = () => {
				try {
					legacy.push(mountSidebarEntry(controller));
					legacy.push(mountPanel(controller));
				} catch (error) {
					console.warn("[dsh-logcat] legacy mount failed:", error);
				}
			};
			// The drawer is the denser surface for log work: it overlays the conversation
			// instead of replacing it, so a glance costs no layout switch. It therefore
			// stays the default on dsh 0.2 as well; the native `main` + `sidebar.panellist`
			// seats remain available behind an explicit opt-in for persistent panels.
			const native = window.__DSH_LOGCAT_NATIVE_PANEL__ === true
				&& registerNative(ctx, () => h(LogcatPanel, { controller, embedded: true }));
			if (!native) mountLegacy();
			ctx.effect(() => () => {
				styleGuard.disconnect();
				for (const dispose of legacy.splice(0)) dispose();
				style.remove();
			}, "dsh-logcat: ui mounts");
		}
		//#endregion

		exports.apply = apply;
		exports.inject = inject;
		return module.exports;
	}
});
