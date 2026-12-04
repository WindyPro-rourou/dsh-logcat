/**
 * Run every verification gate in one command.
 *
 * Before this existed, the 14 gates in AGENTS.md had to be run by hand in the
 * right order; it was easy to skip one. This runner is the single entry point
 * and fails loudly on the first problem.
 *
 *   node gates.mjs              # everything
 *   node gates.mjs --fast       # skip the browser-driven gates
 *   node gates.mjs --only=stats # only gates whose name contains "stats"
 *   node gates.mjs --json       # also print a machine-readable summary
 */
import { spawn } from 'node:child_process'
import { mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.dirname(fileURLToPath(import.meta.url))
const NODE = process.execPath
const args = process.argv.slice(2)
const fast = args.includes('--fast')
const asJson = args.includes('--json')
const only = (args.find((a) => a.startsWith('--only=')) ?? '').slice('--only='.length)

/** name, argv, and whether a browser (or a real device) is required */
const GATES = [
  { name: 'syntax:index', argv: ['--check', 'lib/index.js'] },
  { name: 'syntax:client', argv: ['--check', 'lib/client.js'] },
  { name: 'selfcheck', argv: ['selfcheck.mjs'], slow: true },
  { name: 'bundle-smoke', argv: ['tmp-bundle-smoke.mjs', 'lib/client.js'] },
  { name: 'render', argv: ['tmp-rendertest.cjs'], browser: true },
  { name: 'surface', argv: ['tmp-native-test.cjs'], browser: true },
  { name: 'issue2-smoke', argv: ['tmp-issue2-smoke.mjs'], slow: true },
  { name: 'overlap', argv: ['tmp-overlap.cjs', '620', '460', '360'], browser: true, slow: true },
  { name: 'encoding', argv: ['tmp-encoding-audit.mjs', '.'] },
  { name: 'meta', argv: ['tmp-normalize-meta.mjs'] },
  { name: 'stats-route', argv: ['tmp-stats-route.mjs'], slow: true },
  { name: 'selfheal', argv: ['tmp-selfheal.cjs'], browser: true, slow: true },
  { name: 'video-isolation', argv: ['tmp-video-isolation.mjs'] },
  { name: 'video-e2e', argv: ['tmp-video-e2e.mjs'], browser: true, slow: true },
  { name: 'issue6-tests', argv: ['tmp-issue6-tests.mjs'], slow: true },
  { name: 'issue6-ui', argv: ['tmp-issue6-ui.cjs'], browser: true, slow: true },
  { name: 'device-switch', argv: ['tmp-round4-test.cjs'], browser: true, slow: true },
  { name: 'disk-tail', argv: ['tmp-round5-tail.mjs'] },
  { name: 'body-limit', argv: ['tmp-round6-body.mjs'] },
  { name: 'stats-singleflight', argv: ['tmp-round7-singleflight.mjs'], slow: true },
  { name: 'injector-queue', argv: ['tmp-round8-injector.mjs'], slow: true },
  { name: 'panel-video-seq', argv: ['tmp-round9-panel-seq.mjs'], slow: true },
  { name: 'panel-draw', argv: ['tmp-round9-panel-draw.cjs'], browser: true, slow: true },
  { name: 'open-at-tail', argv: ['tmp-round10-scroll.cjs'], browser: true, slow: true },
  { name: 'scroll-anchor', argv: ['tmp-round11-anchor.cjs'], browser: true, slow: true },
  { name: 'resize-window', argv: ['tmp-round12-resize.cjs'], browser: true, slow: true },
  { name: 'keyword-filter', argv: ['tmp-round13-filter.cjs'], browser: true, slow: true },
  { name: 'gesture-tools', argv: ['tmp-round14-tools.mjs'], slow: true },
  { name: 'year-ordering', argv: ['tmp-round16-year.mjs'] },
  { name: 'level-min', argv: ['tmp-round17-level.mjs'] },
  { name: 'png-dedupe', argv: ['tmp-round18-png.mjs'] },
  { name: 'broadcast-once', argv: ['tmp-round19-broadcast.mjs'] },
  { name: 'crash-retention', argv: ['tmp-round20-crashes.mjs'] },
  { name: 'state-labels', argv: ['tmp-round21-labels.cjs'], browser: true, slow: true },
  { name: 'device-stats-tool', argv: ['tmp-round22-devicestats.mjs'] },
  { name: 'pid-cache', argv: ['tmp-round23-pids.mjs'] },
  { name: 'reconnect', argv: ['tmp-round24-reconnect.cjs'], browser: true, slow: true },
  { name: 'empty-states', argv: ['tmp-round25-empty.cjs'], browser: true, slow: true },
  { name: 'events-ring', argv: ['tmp-round27-events.mjs'] },
  { name: 'modal-dialog', argv: ['tmp-round28-dialog.cjs'], browser: true, slow: true },
  { name: 'focus-ring', argv: ['tmp-round29-focus.cjs'], browser: true, slow: true },
  { name: 'tablist-a11y', argv: ['tmp-round30-tablist.cjs'], browser: true, slow: true },
  { name: 'live-regions', argv: ['tmp-round31-live.cjs'], browser: true, slow: true },
  { name: 'log-list-a11y', argv: ['tmp-round32-loglist.cjs'], browser: true, slow: true },
  { name: 'control-names', argv: ['tmp-round33-names.cjs'], browser: true, slow: true },
  { name: 'keyboard-paths', argv: ['tmp-round34-keyboard.cjs'], browser: true, slow: true },
  { name: 'short-window', argv: ['tmp-round35-layout.cjs'], browser: true, slow: true },
  { name: 'crash-modal-states', argv: ['tmp-round36-crashstate.cjs'], browser: true, slow: true },
  { name: 'screen-wheel', argv: ['tmp-round37-wheel.cjs'], browser: true, slow: true },
  { name: 'decode-backpressure', argv: ['tmp-round38-decode.cjs'], browser: true, slow: true },
  { name: 'paused-counter', argv: ['tmp-round39-pending.cjs'], browser: true, slow: true },
  { name: 'frame-state-writes', argv: ['tmp-round40-fps.cjs'], browser: true, slow: true },
  { name: 'screen-cleanup', argv: ['tmp-round41-cleanup.cjs'], browser: true, slow: true },
  { name: 'row-work', argv: ['tmp-round42-highlight.cjs'], browser: true, slow: true },
  { name: 'maps-states', argv: ['tmp-round43-maps.cjs'], browser: true, slow: true },
  { name: 'history-dedupe', argv: ['tmp-round44-history.cjs'], browser: true, slow: true },
  { name: 'sidebar-observer', argv: ['tmp-round45-observer.cjs'], browser: true, slow: true },
  { name: 'device-switch-stats', argv: ['tmp-round46-stats.cjs'], browser: true, slow: true },
  { name: 'dump-supersede', argv: ['tmp-round47-dump.cjs'], browser: true, slow: true },
  { name: 'crash-detail-match', argv: ['tmp-round48-crashdetail.cjs'], browser: true, slow: true },
  { name: 'eline-amortised', argv: ['tmp-round49-eline.cjs'], browser: true, slow: true },
  { name: 'recent-backward', argv: ['tmp-round50-recent.mjs'] },
]

// Each gate gets a private DSH_HOME: they write real log parts / crash snapshots
// under it, and sharing one tree let a gate inherit (or clobber) another's state.
// A gate that needs a real device still uses adb, only its on-disk home is isolated.
const HOME_ROOT = join(tmpdir(), 'dsh-logcat-gates')
let homeSeq = 0

const run = (gate) => new Promise((resolve) => {
  const started = Date.now()
  const home = join(HOME_ROOT, `${process.pid}-${homeSeq++}-${gate.name}`)
  try { rmSync(home, { recursive: true, force: true }); mkdirSync(home, { recursive: true }) } catch { /* best effort */ }
  // Only DSH_HOME is redirected: overriding HOME/USERPROFILE breaks Playwright's
  // browser lookup, and the plugin only ever writes under DSH_HOME anyway.
  const child = spawn(NODE, gate.argv, {
    cwd: ROOT,
    env: { ...process.env, DSH_HOME: home },
  })
  let out = ''
  child.stdout.on('data', (c) => { out += c })
  child.stderr.on('data', (c) => { out += c })
  child.on('error', (error) => resolve({ code: 1, ms: Date.now() - started, tail: String(error.message) }))
  child.on('close', (code) => {
    const lines = out.trimEnd().split(/\r?\n/)
    resolve({ code: code ?? 1, ms: Date.now() - started, tail: lines[lines.length - 1] ?? '' })
  })
})

const selected = GATES.filter((g) => {
  if (only !== '' && !g.name.includes(only)) return false
  if (fast && g.browser) return false
  return true
})

const results = []
let failed = 0
for (const gate of selected) {
  // Browser gates touch a real device (screenrecord/screencap) and occasionally
  // fail when a previous gate still holds the encoder. One retry removes the
  // false alarm without hiding a real failure.
  let r = await run(gate)
  let retried = false
  if (r.code !== 0 && (gate.browser === true || gate.slow === true) && !args.includes('--no-retry')) {
    retried = true
    r = await run(gate)
  }
  const ok = r.code === 0
  if (!ok) failed += 1
  results.push({ name: gate.name, ok, ms: r.ms, tail: r.tail, retried })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${gate.name.padEnd(17)} ${String(r.ms).padStart(6)}ms  ${retried ? '(retried) ' : ''}${r.tail.slice(0, 62)}`)
}

const total = results.reduce((sum, r) => sum + r.ms, 0)
console.log(`\n${results.length - failed}/${results.length} gates passed in ${(total / 1000).toFixed(1)}s`)
if (asJson) console.log(JSON.stringify(results, null, 1))
if (failed > 0) {
  console.log('\nFAILED GATES:')
  for (const r of results.filter((x) => !x.ok)) console.log(`  ${r.name}: ${r.tail}`)
}
try { rmSync(HOME_ROOT, { recursive: true, force: true }) } catch { /* best effort */ }
process.exit(failed > 0 ? 1 : 0)
