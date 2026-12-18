# calendar-visualizer (Year Planning Tool)

An interactive full-year calendar that overlays weekends, holidays, and custom project phases — a
single-screen tool for planning and visualizing a year at a glance.

## Status

**Functional — staying on `workers.dev` for now** (2026-06-29). Works end to end and has unit tests.
Intentionally stays on the `workers.dev` URL until the product is fleshed out — the near-term work
is product definition, not a domain decision.

## Vision

A genuinely useful year-at-a-glance planner: drop in your project phases, holidays, and key dates
and see the whole year laid out, with overlays that make conflicts and gaps obvious. Shareable, and
configurable to _your_ year — not a fixed demo.

## Current state (2026-06-29)

- Functional full-year grid with weekend/holiday/phase overlays; unit-tested (`src/lib`).
- Astro + React + PandaCSS, built static.
- **Stays on `workers.dev` intentionally** — no custom domain until the product is defined; a domain
  decision is deferred, not blocking.
- Data is largely hardcoded (a fixed year + sample phases), not user-supplied.

## Stack

Astro + React + PandaCSS, Cloudflare (static assets).

## Roadmap

### Phase 1 — Define the product

- [ ] Decide what the product actually does and who it's for — the blocking question.
- [ ] Defer the domain decision until then; stay on `workers.dev` in the meantime.
- [ ] Backlog (2026-12-18): decide which year the calendar shows. `src/components/calendar.tsx`
      (line 193 on 2026-12-18) always draws 2025. The page never prints the year. So the live page
      shows the weekdays and US holidays of last year with no label. Decide this together with the
      purpose of the app. There are two options: show the current year, or keep a fixed year and
      label it.
  - With the year change, use the position of each weekday header as its React key (`calendar.tsx`
    line 138). The code now uses the letter, so the keys S and T occur twice. This has no visible
    effect, because Astro prerenders the page without a client directive.

### Phase 2 — Make it yours (follows product definition)

- [ ] User-configurable data: pick the year, enter your own phases/holidays/dates (not hardcoded).
- [ ] Persist a configuration (URL-encoded state or storage).

### Phase 3 — Share & export (follows product definition)

- [ ] Shareable view links; export to image/PDF or `.ics`.

## Related

- App: [`apps/calendar-visualizer`](../../../apps/calendar-visualizer/)
- Cross-cutting: Sentry + PostHog observability are live fleet-wide (projects closed 2026-07-30; see
  the [changelog](../../changelog/)).
