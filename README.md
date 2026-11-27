# Pulse

**A million log lines. Not one dropped frame.**

Pulse is a log explorer that generates, searches and tails 1,000,000 security log lines in the browser. A Web Worker owns the search, a virtualized list renders only the rows on screen, and a built-in Performance Lab lets you switch the optimizations off and watch the frame rate collapse.

- Live: https://pulse-vishwajeet.vercel.app (placeholder)
- Code: https://github.com/Vishwazeer/pulse

## Features

- **1M lines generated in a Web Worker** with a progress loader. Each row is a pure function of `(seed, index)`, so the data is identical on every machine and in every test.
- **Compact column store.** Rows live in typed arrays (timestamp, level, source, template id, two numeric args): 20 bytes a row, about 19 MB for a million. Message text is expanded from 43 templates only when a row is drawn or searched.
- **Virtualized table** (TanStack Virtual): fixed 24 px rows, sticky header, monospace columns, level chips.
- **Search in the worker via Comlink**: plain text or regex, match case, 150 ms debounce, match count and query time in ms, highlights computed in the worker for the rows in view. Invalid regexes show an inline error and keep the previous results.
- **Incremental narrowing.** Extending a plain query (`fail` to `failed pass`) scans only the previous results instead of all million lines.
- **Live mode** appends about 50 lines a second to both threads. At the bottom, the list follows; scrolled away, the position holds exactly and a "N new lines" pill offers "Jump to latest".
- **Histogram on `<canvas>`**: 160 time buckets stacked by level. Drag across bars to filter a time range (a binary search over sorted timestamps), double-click to clear.
- **Level and source filters** (bitmasks, applied before any string work). Alt-click a level to isolate it.
- **Performance Lab**: Optimized vs Naive (first 20,000 rows as real DOM, search and highlighting on the main thread), live FPS with a 30 s sparkline, last and peak list render time from React `<Profiler>`, last search time and where it ran, long tasks and blocking time, DOM node count, JS heap, and INP / LCP / CLS from `web-vitals`. A benchmark button runs the same three scans on the main thread and in the worker.
- **Keyboard**: `/` search, `j` / `k` move, `Enter` opens the detail panel, `Esc` closes.
- Dark by default, light theme toggle, SVG mark and favicon, Open Graph tags, reduced-motion support.

## Tech stack

React 19, TypeScript (strict), Vite, TanStack Virtual, Comlink, web-vitals, Vitest + React Testing Library, Playwright, ESLint, GitHub Actions. Fonts self-hosted with `@fontsource` (Inter, JetBrains Mono).

## Architecture

```mermaid
flowchart LR
  subgraph Main["Main thread"]
    UI["React UI<br/>search box, filters, histogram"]
    VL["Virtual list<br/>~40 rows in DOM"]
    MS["Store copy<br/>typed arrays"]
    NE["LogEngine (Naive mode only)"]
    LAB["Performance Lab<br/>FPS, Profiler, web-vitals"]
  end
  subgraph Worker["Web Worker"]
    GEN["Generator<br/>seeded, 1M rows"]
    WS["Store<br/>typed arrays"]
    WE["LogEngine<br/>search, narrow, histogram, highlight"]
  end
  UI -- "query, filter, range (Comlink)" --> WE
  WE -- "Uint32Array indices + histogram (transferred)" --> UI
  GEN --> WS --> WE
  WS -- "copy, transferred once" --> MS
  MS --> VL
  VL -- "visible row ids" --> WE
  WE -- "highlight ranges" --> VL
  UI -- "live batch (50 lines/s)" --> WS
  UI -- "live batch" --> MS
  MS --> NE
```

Both threads run the same `LogEngine` class. In Optimized mode the worker's copy answers every query; in Naive mode the main thread's copy does, synchronously. The comparison in the lab is therefore the same algorithm in two places, not two different implementations.

## Getting started

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # Vitest unit + component tests
npm run typecheck
npm run lint
npm run build && npm run preview
npx playwright install chromium && npm run e2e
```

Deploys on Vercel with no configuration (Vite preset, output `dist`).

## Numbers

Measured on [measure: machine, browser]. Fill these in from the Performance Lab after deploying.

| Metric | Naive | Optimized |
| --- | --- | --- |
| Generate 1M lines (worker) | [measure] ms | [measure] ms |
| Search "failed password", 1M lines | [measure] ms, page frozen | [measure] ms, page responsive |
| Narrowed search (query extended) | n/a | [measure] ms |
| Rows in the DOM | 20,000 | [measure] (about 40) |
| DOM nodes | [measure] | [measure] |
| First render of the list | [measure] ms | [measure] ms |
| FPS while scrolling | [measure] | [measure] |
| FPS with live mode on | [measure] | [measure] |
| Long tasks during a search | [measure] | [measure] |
| INP | [measure] ms | [measure] ms |
| LCP | [measure] s | [measure] s |
| CLS | [measure] | [measure] |
| Memory for 1M rows (typed arrays) | 19.1 MB | 19.1 MB |

## How I used AI

AI (Claude) drafted most of the first pass: the typed-array store, the generator, the engine, the components and the test scaffolding. I set the constraints it worked to (20 bytes a row, pure per-row generation, one engine shared by both modes, no state updates from the Profiler into the list) and reviewed each piece against them. The parts I checked by hand are listed in [AI_WORKFLOW.md](./AI_WORKFLOW.md), along with how each is tested.

## Known gaps

- A pathological regex (catastrophic backtracking) can stall the worker; there is no timeout yet. The UI stays responsive, but results stop updating until the scan ends.
- Highlights for rows scrolled into view arrive one worker round-trip later (usually under a frame).
- Naive mode intentionally caps at 20,000 rows; it exists to be slow.
- The production build aliases `react-dom/client` to the profiling build so `<Profiler>` timings work in the deployed lab.
- `og:image` is an SVG; some social platforms want a PNG.
