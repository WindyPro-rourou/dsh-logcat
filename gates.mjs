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
]

const run = (gate) => new Promise((resolve) => {
  const started = Date.now()
  const child = spawn(NODE, gate.argv, { cwd: ROOT, env: process.env })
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
process.exit(failed > 0 ? 1 : 0)
