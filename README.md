# A Certain Helpful Archive (ACHA)

A collaborative worldbuilding and live-session companion for tabletop (D&D-style) play.

ACHA is an Obsidian-style notes-and-graph app where a GM and their players share one
living world bible — characters, factions, locations, items, events — and run sessions
against it in real time. Notes link to each other with `[[wiki-links]]`, the links become
a live force-directed graph, and an AI assistant proposes structure it finds in your
prose without ever writing to canon on its own.

It is deliberately **not a virtual tabletop**: no battle maps, no tokens, no grids, no
fog-of-war, no dice engine.

## Status

Early scaffold. The toolchain, Convex schema, GM/player visibility enforcement, design
system, app shell, and the live graph renderer are in place. The editor is a stub —
wiki-links, backlinks, search, presence, co-editing, and the AI panel are still to come.

See `ACHA-Project-Spec.md` for the full product and technical spec, and
`acha-ui-mockup.html` (open directly in a browser) for the original visual reference.

## Stack

- **Vite + React 19 + TypeScript** — a single-page app. Every screen is behind auth and
  Convex is the entire backend, so there is no SSR or SEO surface to justify a
  meta-framework.
- **Convex** — database, backend functions, auth, and realtime sync via reactive
  subscriptions.
- **Tailwind v4** with hand-styled Radix primitives.
- **d3-force + rough.js on canvas** for the graph.
- **TipTap (ProseMirror)** for the editor.

## Getting started

```bash
npm install
npx convex dev      # once, interactively — creates the deployment and writes .env.local
npm run dev         # runs Vite and `convex dev` together
```

Then seed a demo vault (mirrors the world in the UI mockup):

```bash
npx convex run seed:seedDemoVault
```

| Script | Does |
| --- | --- |
| `npm run dev` | Vite + `convex dev` together |
| `npm run build` | Typecheck and production build |
| `npm run lint` | ESLint |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Vitest (includes the visibility leak suite) |

## The one rule to know before contributing

Convex has **no row-level security**. Every `nodes` and `edges` document carries
`visibility: 'gm_only' | 'shared'`, and that filter is enforced *inside Convex query
functions* — never in React. Hiding a GM secret only in the UI still ships it in the
network payload, which is a leak.

You should not need to think about this day to day, because it is enforced structurally:
`authedVaultQuery` (in `convex/lib/functions.ts`) type-erases `nodes` and `edges` out of
`ctx.db`, so unfiltered reads do not compile. Use `ctx.vaultDb`. An ESLint rule and
`convex/tests/visibility.test.ts` back it up.

The GM/Player toggle in the top bar is a **preview for the GM only**. It is not an access
control mechanism; a player account never receives GM data from the server regardless of
any client state.

## Licence

Unreleased.
