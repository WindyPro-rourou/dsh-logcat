# Optimization log

Every round here changed something measurable or fixed a reproducible defect, and
passed the full gate suite (`node gates.mjs`). Baseline at round 0 = release 0.9.6.

**Baseline (0.9.6)**

| metric | value |
|---|---|
| host ingest | 402,641 lines/s, 15 WS frames per 20k lines, 268 B/line |
| panel render (batched, 4000 lines) | 23.3 ms main-thread CPU per 1000 lines |
| panel render (legacy single-frame, 4000 lines) | 998.3 ms per 1000 lines |
| `lib/client.js` / `lib/index.js` | 118,641 B / 192,245 B |
| gate suite | 14 gates, run by hand |

## Rounds

| # | category | change | evidence | metric / outcome |
|---|---|---|---|---|
| 1 | maintainability | `gates.mjs` runs all 16 gates in one command (`--fast`, `--only=`, `--json`); `npm run gates` | the 14 gates in AGENTS.md had to be invoked individually and in the right order; skipping one is easy | 16/16 in 66 s, one command; first failure is reported with its last line |
| 2 | correctness | memory usage is derived from `MemAvailable` instead of `MemFree`; `availableMemKb` added to `/stats` | `MemFree` is only fully unused RAM — on this device it is 196 MB of 7.7 GB while `MemAvailable` is 2.1 GB, so the panel reported 98% used on a device with 2 GB free | `memPct` 98% → **73%** on V2061A; new gate asserts `usedMemKb = total − available` and fails if the MemFree-only value reappears |
| 3 | performance | CPU sampling reads `/proc/stat` and derives the percentage from the delta between samples instead of spawning `top -b -n 1`; a gap > 15 s restarts the delta | `top -b -n 1 | head -8` measured **435 ms** per sample on this device (issue #6 asked for exactly this); `head -1 /proc/stat` is one file read | sample cost **435 → 257 ms** (the rest is the adb spawn itself); `cpuPct` 44 on the second sample; gate now asserts 8 tick counters, a valid `cpuPct`, and < 400 ms per sample |
| 4 | correctness | `pickSerial` captures the previous serial **before** overwriting it; the `device-state` branch writes the mapped array back to `devicesRef` | `prev` was read after `serialRef.current = next`, so `prev === next` always and the "events off" message never fired — switching devices with 事件 on leaked a `logcat -b events` child per switch. `device-state` mapped `devicesRef.current` without assigning it, so a second state frame reverted the first device | new `device-switch` gate: switching A→B sends `events off` for A and `events on` for B, and two `device-state` frames both stick in the dropdown (6/6) |
| 5 | performance | `readDiskTail` collects each file's tail with `slice` and reverses the chunk list once, instead of `unshift`ing every line | the result was built with `out.unshift(lines[j])` — each call moved the whole array, so a 20 000-line tail was O(n²); `history()` asks for up to 20 000 lines | 20 000-line tail **26.6 → 2.28 ms** (~12×); new `disk-tail` gate asserts order (oldest → newest), that a 50-line tail ends at the newest line, and < 12 ms |
| 6 | robustness | the 64 KB request-body guard counts **bytes** on all five body-reading routes | the guard added the current chunk's length to the *number of chunks* already buffered (`chunks.length + chunk.length`), so a 1 MB body sent in 1 KB chunks computed 2048 and was buffered without limit; `/exec` already did it correctly | new `body-limit` gate: a 5 MB body in 1 KB chunks now returns **413 in ≤1 ms** on `/package`, `/keyevent`, `/wifi-connect`, `/wifi-disconnect`, `/mem-search`, and a small body is still accepted (11/11) |
| 7 | performance | `statsCached` is single-flight: the in-flight promise is cached and shared, and a failure is never cached | the cache was written only *after* the await, so N panels polling inside the same 2 s window all missed and each spawned its own heavy `adb shell` (getprop ×5 + `wm size` + `dumpsys battery`) | 5 concurrent `/stats` calls now cost **198 ms** — one sample — instead of ~5 × 219 ms; new `stats-singleflight` gate asserts shared object identity, ~one-sample cost, a free cache hit and TTL expiry |
| 8 | correctness | `InputChannel` keeps a FIFO queue of in-flight gestures instead of one `pending` slot, and the null guard now runs before the `child.stdin` dereference | with one slot, two concurrent gestures cross-resolved: reply #1 resolved gesture #2, reply #2 was dropped, gesture #1 hit its 4 s timer, returned null and the caller fell back to a second `adb shell input …` — **the key was delivered twice** and one request stalled | two concurrent `/keyevent` on the real device: **4356 ms → 12 ms**, both `injected: true` (was one injected + one shell fallback); new `injector-queue` gate covers queue shape, guard order and the behavioural pair |
| 9 | correctness (regression) | screen bytes are gated per transport: `__videoSubscribed` for `svideo`, `__screenSubscribed` for `simage` | the 0.9.5 isolation gate used ONE flag for both. The panel starts H.264 with `{type:"video",on:true}` and immediately sends `{type:"screen",on:false}` to stop the 1 fps PNG loop — that cleared the shared flag, so **every video frame was dropped** and the panel sat at "H.264 · 0fps" with a blank canvas | real panel bundle + fixed host: **canvas draws 0 → 22**, badge `0fps → 1fps`; `video-isolation` now covers 4 client shapes plus the exact regression; new `panel-video-seq` and `panel-draw` gates replay the panel's message sequence end to end |
