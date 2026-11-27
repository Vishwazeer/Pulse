# AI workflow

How AI was used to build Pulse, what a reviewer should check, and how each part is tested.

## What AI drafted

| Area | Files | Drafted by AI | Human decisions |
| --- | --- | --- | --- |
| Row model and store | `src/lib/store.ts`, `src/lib/schema.ts` | Typed-array columns, growth by doubling, batch append | 20 bytes a row; template + two args instead of strings |
| Generator | `src/lib/generator.ts`, `src/lib/rng.ts` | Mulberry32, per-row hashing, inverse-CDF timestamps, incident windows | Every row must be a pure function of `(seed, index)` |
| Search and filters | `src/lib/search.ts`, `src/lib/engine.ts` | Matcher, bitmask filters, narrowing, time slicing, histogram | Filters run before string expansion; invalid regex keeps old results |
| Worker | `src/worker/logs.worker.ts`, `src/lib/workerClient.ts` | Comlink API, transfers | Results go back as transferred `Uint32Array`s, never arrays of objects |
| UI | `src/components/*`, `src/App.tsx`, `src/styles/app.css` | Components, canvas drawing, CSS | Layout, tokens from the family brief, copy, keyboard model |
| Performance Lab | `src/components/PerfLab.tsx`, `src/lib/metrics.ts` | FPS loop, long-task observer, web-vitals wiring | Metrics in an external store so the list never re-renders for them |
| Tests | `src/**/*.test.ts(x)`, `e2e/*` | Test cases and fixtures | Which invariants are worth pinning |

## What to review

1. **Timestamps stay sorted.** `generateLogs` walks a cumulative rate grid forward only; `sliceByTime` depends on that for its binary search. Live rows start at `max(now, lastTs)`.
2. **Narrowing is only used when it is safe.** `canNarrow` refuses regex, shortened queries, case changes and wider filters. A test compares narrowed and full scans.
3. **Live appends and searches never cross.** Comlink calls are processed in order by the worker; stale search responses are dropped on the main thread.
4. **No render loops from metrics.** `<Profiler>` writes to a buffer that is flushed on the FPS tick into an external store read only by the lab.
5. **Regex safety.** There is no timeout for a catastrophic pattern; queries are capped at 256 characters and highlights at 32 ranges a line.
6. **Accessibility.** Toggles use `aria-pressed`, the mode switch is a radio group, the search error is `role="alert"` and linked with `aria-describedby`, the pill is `role="status"`.

## How it is tested

- **Unit (Vitest)**: generator determinism and a snapshot of the first lines, sorted timestamps, template consistency, live batch determinism; plain, case-sensitive and regex matching, invalid regex, highlight ranges, zero-length matches, brute-force agreement, narrowing; level and source filters, time slicing, histogram totals, engine append and cache behaviour, store growth.
- **Component (React Testing Library)**: search box count and timing, regex toggle, inline error, `<mark>` rendering with offsets, level toggles.
- **End to end (Playwright)**: search with highlighting, regex error, keyboard navigation and detail panel, Optimized vs Naive row counts, benchmark, live mode holding scroll position and the jump pill.
- **CI**: install, lint, typecheck, unit tests and build on every push; Playwright in a second job.
