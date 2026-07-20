# A Certain Helpful Archive (ACHA) — Project Spec: Collaborative D&D Companion

## 0. Key decisions at a glance

ACHA is a **collaborative worldbuilding + live-session companion for tabletop
(D&D-style) play** — a shared world bible plus a live session layer for one group
at a time. The load-bearing decisions:

- **Backend is Convex.** Live co-editing is a core goal, and Convex's reactive
  model is built for exactly that (see §2a).
- **Frontend is a Vite + React SPA.** ACHA is a client-heavy app behind a login
  with no SEO/SSR surface, so a lean SPA fits better than a full meta-framework
  (see §2).
- **AI is pluggable over two transports** — a cloud API (free-tier Gemini, the
  always-on default) and an opt-in **local CLI bridge** (Claude Code / Codex /
  Antigravity CLI) that unlocks stronger subscription models for the world-author
  (see §2b).
- **GM vs. Player visibility is a first-class, server-enforced concept** (§2d) —
  the single most important correctness requirement in the app.
- **Live presence** (who's viewing/editing what, live cursors) is a core feature
  (§2c).
- **Sessions + initiative tracking are core**, not "later" (§6).
- **AI organizes, never invents; nothing enters canon without human accept**
  (§2b).
- **Aesthetic**: beige notebook/doodle, Kalam+Nunito type pairing, sketchy
  `rough.js` graph (§3–§5).
- **Explicit non-goal: this is not a VTT** (§9) — no maps, tokens, grids,
  fog-of-war, or dice engine.

## 1. What this is

A worldbuilding tool and live-play companion for tabletop RPG groups — an
Obsidian-style notes-and-graph app where a GM and their players share one living
world bible (characters, factions, locations, items, events) and run sessions
against it in real time. It treats "this note is a character" and "this edge
means rival_of, not just linked_to" as first-class, and lets the GM keep secrets
from players inside the same shared vault.

It is **not** trying to out-feature Obsidian's plugin ecosystem, and it is **not**
a virtual tabletop (see §9). It's the wiki + session layer, done well, for one
group at a time.

## 2. Tech stack

- **Frontend**: **Vite + React + TypeScript**, single-page app. ACHA is a
  client-heavy app that lives behind a login, with reactive state streaming from
  Convex and no SEO or server-rendering surface — so a lean SPA is the right fit,
  with less framework machinery than a meta-framework would add. Ships as a
  **hosted web app** (Convex is cloud-only — a collaborative tool wants a URL you
  send your group, not a per-machine installer). An Electron wrapper is a trivial
  add later if a desktop shortcut is ever wanted, and would change nothing below.
- **Backend + database + realtime**: **Convex.** Reactive document database;
  backend logic is TypeScript functions (queries/mutations/actions) that run on
  Convex. Realtime sync, presence, and live co-editing all come from Convex's
  reactive subscriptions — no separate websocket/subscription layer to manage.
- **AI**: pluggable providers over **two transports** — a cloud API (called from
  a Convex action) and an opt-in **local CLI bridge** running on the author's own
  machine (see §2b). Native structured output for extraction. On-demand only
  (button press), never on autosave/keystroke.
- **Graph**: **`d3-force`** for the physics simulation + **`rough.js`** for the
  hand-drawn rendering — the standard, well-optimized pairing rather than a
  hand-rolled loop. Live 2D force layout; full interaction spec in §5.
- **Editor**: a structured rich-text/markdown editor with room for `[[wiki-link]]`
  autocomplete and inline GM-only blocks — **TipTap** (ProseMirror) is the
  natural fit and has a first-party Yjs binding for the collaborative-editing path
  in §2c.
- **Fonts**: `Kalam` (headers, node labels, handwritten UI accents), `Nunito`
  (body text + note content — keep the actual lore in the readable font, doodle
  treatment stays on chrome/graph only).

### 2a. Why Convex (and the tradeoffs we accept)

Convex is chosen because live collaboration is core: it's reactive by default —
when data changes, every subscribed client updates automatically, with no
subscription code, polling, or manual cache invalidation. Presence, the live
graph, and co-editing all fall out of that reactivity for free, which is exactly
the hard part of a multiplayer app.

Tradeoffs we're knowingly taking on (don't rediscover these mid-build):
- **No row-level security.** Convex has no RLS primitive. All access control —
  crucially the GM/player visibility rule in §2d — must be enforced *inside every
  query/mutation function*. This is the single most important correctness
  requirement in the app; a visibility check missed in a function is a leaked GM
  secret.
- **No native vector search.** Convex has no built-in `pgvector` equivalent. The
  "related notes" embeddings feature (§6, later) needs either a Convex vector
  component/external vector store, or — given a campaign vault is realistically
  hundreds of notes — brute-force cosine similarity over cached embedding vectors
  stored on the node document. The brute-force option is simplest and fine at
  this scale.
- **Cloud-only, document model.** No self-hosting; data is documents, not
  relational SQL. Fine for this product, but it means no portable SQL export and
  no "own your own server" story.

### 2b. AI backend architecture (pluggable, two transports)

The AI feature sits behind one interface, but the model can be reached over two
**transports** — a cloud API or a local CLI — so you can use whichever gives the
best model access.

```ts
interface AIProvider {
  analyzeNote(content: string, schema: JSONSchema): Promise<Suggestion[]>  // structured extraction
  chat(messages: Message[]): Promise<string>                              // Creative Assistant
}
```

**Why two transports:** API access and subscription access are priced very
differently. On the API side, realistically only the **free-tier Gemini API** is
available. The **CLI subscriptions** (Claude Code, Codex, Antigravity CLI) give
access to much stronger models at no extra per-call cost. So the API is the
always-available baseline, and the CLIs are the "better model" path for whoever's
doing the world-building.

**Transport A — Cloud API (default, universal).** Provider called from a Convex
action; key in Convex env vars.
- `GeminiProvider` (free tier) — **default and universal fallback.** Zero local
  setup, works for anyone including players, and is what ACHA uses whenever no CLI
  bridge is reachable.
- `AnthropicProvider` / `OpenAIProvider` — available if paid API keys are ever
  added; not required.

**Transport B — Local CLI bridge (better models, opt-in).** The constraint that
shapes this: a Convex cloud action **cannot** shell out to a CLI installed on your
machine — the backend runs in the cloud, not locally. So CLI access lives in a
**local companion process** instead:
- The **bridge** runs on your machine (where the CLIs are installed and logged
  in), exposes a `127.0.0.1`-only HTTP endpoint, shells out to the CLI, and
  normalizes each CLI's output into `Suggestion[]`.
- Your ACHA browser tab calls that localhost endpoint for the model call, then
  writes the returned proposals into Convex through the normal mutation path — so
  suggestions still sync to the group and flow into the diff/accept panel. **Only
  the model call is local; everything else stays in Convex.**
- CLI adapters (the bridge normalizes each):
  - `codex exec --json --output-schema <schema.json>` — strictest structured-output
    guarantee (JSON-Schema-enforced); the best pick for the extraction pass.
  - `claude -p "<prompt>" --output-format json` — Claude Code.
  - `agy -p "<prompt>"` — Antigravity CLI (Google's Go-based replacement for the
    former Gemini CLI; the binary is `agy`). JSON mode has historically been
    flaky; if `--output-format json` misbehaves, fall back to prefixing a fixed
    marker string and parsing around it.

**This fits how the feature is actually used.** "Analyze this note" is a solo
*authoring* action done by whoever's building the world (you / the GM), not a live
multiplayer action players trigger. Running it locally against the author's CLIs
is therefore a natural fit, not a hack. Players never need the bridge — they get
the API default or simply don't use AI.

**Settings & detection.** The "AI Backend" dropdown lists the API providers plus
any CLI providers whose bridge is currently reachable on localhost. If the bridge
isn't running, CLI options are disabled and ACHA falls back to the Gemini API
default — the feature never hard-fails for want of a local process.

**Bridge must handle:**
- **CORS** — set `Access-Control-Allow-Origin` for the ACHA app origin. (Browsers
  treat `localhost` as a secure context, so an https app calling `http://localhost`
  is normally allowed, but CORS still applies.)
- **Security** — bind to `127.0.0.1` only and require a local token; a process
  that shells out to CLIs must never be reachable off-machine.

**Use native structured output; tier models by task.** On either transport the
extraction pass uses schema-enforced JSON (API response schemas, or `codex`'s
`--output-schema`), not freeform parsing. Extraction is mechanical structured work
→ use a cheap/fast model; Creative Assistant brainstorming → use a stronger model.

**Runtime hygiene:** timeout every call and disable its trigger button while in
flight, so a slow provider or hung CLI can't wedge the UI. Cache/dedupe an
extraction pass per note version so re-opening a note doesn't re-run an identical
call.

**AI behavior principles:** AI *organizes*, it doesn't invent.
Organizer mode (default) is descriptive-only; Creative Assistant mode may
brainstorm on request. The background "Analyze this note" pass is always
organize-only regardless of mode. **Hard rule:** nothing the AI proposes enters
canon automatically — every proposed node/edge sits in `proposed` status until a
human accepts it in the diff panel.

### 2c. Live presence & co-editing

- **Presence**: a `presence` table clients heartbeat into (userId, current
  nodeId, cursor position, lastSeen). Everyone subscribes; the UI shows avatars
  of who's in the vault, who's viewing the current note, and live cursors within
  a note. Stale entries (no heartbeat) drop off.
- **Co-editing**: multiple people editing the same note's body at once, live.
  For real simultaneous typing without clobbering, the correct tool is a **Yjs
  CRDT** bound to the TipTap editor, with the Yjs document synced through Convex —
  edits merge at the character level, so two people in the same paragraph both
  keep their work. Field-level last-write-wins (plain reactive text field) is the
  simpler option and is acceptable *if* people realistically edit different notes
  at once; it will overwrite on true simultaneous same-field edits. Given
  collaboration is now a headline feature, plan for the Yjs path — but it's fine
  to ship LWW first and swap the binding in, since the editor choice (TipTap) is
  already Yjs-ready.
- **Scope guard**: presence/co-editing is *within one group's shared vault*. Not
  cross-group, not public. One vault = one table.

### 2d. GM / Player visibility (the critical feature)

Every node **and** every edge carries a `visibility` field: `'gm_only' | 'shared'`.

- **Server-enforced, not UI-hidden.** The visibility filter lives in the Convex
  query functions: a player's session must never receive `gm_only` documents over
  the wire. Hiding them only in React is a leak — a player could read them from
  the network payload. This is the #1 thing to get right and to test.
- **Field-level secrets within a shared note.** A note can be `shared` overall
  but contain GM-only blocks (e.g. an NPC's true motive). Model these as marked
  sections in the content that the server strips for player queries, or as
  separate linked `gm_only` nodes — pick one and be consistent; stripping
  server-side is required either way.
- **Role**: each member of a vault has a role (`gm` | `player`). Only GMs create
  `gm_only` content and see the GM view. The app has a GM/Player view toggle, but
  the toggle only affects a GM previewing what players see — a player account
  never has access to GM data server-side regardless of any client toggle.

## 3. Visual direction

Beige/muted hand-drawn notebook aesthetic — **not** a dark IDE theme.
**Layout is Obsidian-style horizontal three-pane**: narrow file tree | roomy
editor | large graph pane. Floating panels (AI sticky note, initiative tracker)
sit *over* the graph canvas rather than stacked in a column. See the companion
mockup `acha-ui-mockup.html` for the reference implementation of this layout.

**Palette (CSS variables):**
| Token | Hex | Use |
|---|---|---|
| `--bg` | `#EDE3CE` | app background (warm beige) |
| `--panel` | `#F6EFDC` | panels, editor background |
| `--panel-alt` | `#E7DCC0` | secondary panel surfaces, graph pane |
| `--border` | `#C7B98F` | dashed hand-drawn borders |
| `--text` | `#493F30` | primary text |
| `--text-dim` | `#8A7C60` | secondary text |
| `--ai` | `#A08CB5` | AI-proposed state |
| `--confirm` | `#7C9464` | confirmed / accepted state |
| `--warn` | `#C98A4F` | conflicts, GM-secret accent |

**UI motifs:** dashed borders, organic/asymmetric border-radius ("blob" shapes),
slight rotation on cards/tabs/sticky notes, washi-tape treatment on the floating
AI panel. Doodle treatment on **chrome + graph only**; note content stays clean
and readable.

## 4. Meaningful colour system

Colour in ACHA always encodes something — it is never decorative. Two independent
axes:

**Axis 1 — node fill = what a node IS (type / identity):**
| Meaning | Token | Hex |
|---|---|---|
| character | `--character` | `#C9A15A` |
| location | `--location` | `#7FA394` |
| item | `--item` | `#B79B71` |
| event / session | `--session` | `#9C8AA5` |
| **faction nodes** use the faction's own **identity colour**, not a generic type colour | per-faction | e.g. `--bellato #B8654F`, `--holycora #CDBB8C`, `--accretia #7089A0` |

Faction identity colours are **per-world** and user-editable — the three above
are example seeds, replaced per campaign. A character strongly tied to a faction
may carry a thin ring/accent in that faction's colour, so allegiance is readable
at a glance in the graph.

**Axis 2 — edge colour/style = the STATUS of a relationship:**
| Status | Colour | Style |
|---|---|---|
| `confirmed` | `--confirm` (green) | solid, rough stroke |
| `proposed` (AI, awaiting accept) | `--ai` (purple) | dashed, rough stroke |
| `conflict` (AI-flagged contradiction) | `--warn` (orange) | solid, thicker |

Relation *type* (`rival_of`, `member_of`, etc.) is conveyed by an edge **label**
and optional line texture, **not** by hue — hue is reserved for status so
"what's canon vs. what's a suggestion vs. what's broken" is always instantly
legible. Don't overload hue with both status and relation-type meaning.

**Visibility is shown, not coloured:** `gm_only` nodes/edges get a 🔒 lock glyph
and a subtle hatched treatment, so GM secrets read as secret without spending a
hue channel.

## 5. Interactive graph spec

The graph is a **live 2D force-directed layout**, hand-drawn (`rough.js`) styled,
and is the app's signature element. Required behaviors:

- **Force layout / animation**: use **`d3-force`** for the simulation
  (`forceManyBody` repulsion, `forceLink` edge springs, `forceCenter` gravity,
  velocity decay) rather than a hand-rolled loop — it's battle-tested, tuneable,
  and handles alpha decay/settling for you. Render each tick with `rough.js` so
  nodes/edges keep the sketchy look. Motion should be calm, not jittery. (The
  companion mockup hand-rolls a minimal loop purely to demonstrate the feel — the
  production build should use d3-force.)
- **Draggable nodes**: dragging pins a node (fix its `fx`/`fy`), connected edges
  follow live, and releasing unpins it back into the simulation. Works with mouse
  and touch (`touch-action:none`, pointer events).
- **Hover wobble**: on hover, re-jitter the node's rough `seed` so its outline
  redraws with a fresh hand-drawn wobble.
- **Click-to-spotlight**: clicking a node dims everything not directly connected
  to it, focusing its neighborhood.
- **Meaningful colour**: fills and edge colours follow §4 exactly.
- **Live + shared**: because the graph reads from Convex, it updates in real time
  as anyone in the group edits — and it must obey §2d (a player's graph never
  includes `gm_only` nodes/edges, enforced server-side).
- **Accept/reject animation**: accepting an AI-proposed edge animates it from
  dashed-purple to solid-green with a brief width pulse; rejecting fades it out.

## 6. Data model (Convex tables)

Convex schema (document tables; `Id<'table'>` are Convex document ids):

```ts
// convex/schema.ts (shape, not literal)
nodes: {
  vaultId, title,
  type: 'character'|'faction'|'location'|'item'|'event'|'session'|'custom',
  content,                       // markdown body
  folderPath,                    // e.g. '/Characters'
  tags: string[],
  visibility: 'gm_only'|'shared',
  factionColor?,                 // for faction nodes / allegiance accent
  fields?,                       // structured per-type fields (Role, Faction, HP, etc.)
  createdAt, updatedAt,
}
edges: {
  vaultId, sourceId, targetId,
  relationLabel,                 // 'rival_of' | 'member_of' | 'rules_over' | ...
  status: 'proposed'|'confirmed'|'rejected',
  source: 'ai'|'manual',
  visibility: 'gm_only'|'shared',
  confidence?,                   // AI-only, nullable
  createdAt,
}
vaults:    { name, ownerId, factionPalette }
members:   { vaultId, userId, role: 'gm'|'player' }
presence:  { vaultId, userId, nodeId?, cursor?, lastSeen }
sessions:  { vaultId, title, scheduledFor?, sceneNodeId?, notes }
initiative:{ sessionId, order, actorNodeId?, name, hpCurrent?, hpMax?, visibility }
```

Starter relation vocabulary (seeded suggestions, not enforced): `member_of`,
`rules_over`, `trains_at`, `rival_of`, `ally_of`, `hates`, `sibling_of`,
`mentor_of`, `located_in`.

`status` drives the diff-review UX (proposed → confirmed/rejected). `visibility`
on both `nodes` and `edges` drives §2d — **every read function filters on it.**

## 7. Feature catalog (dependency-tagged, build in any order)

**Setup (do first)**
- Convex project + schema (`nodes`, `edges`, `vaults`, `members`, `presence`,
  `sessions`, `initiative`); Vite + React + Convex client wired; auth with vault
  membership + roles. **Visibility-filtering helper that every query composes in**
  — build this once, up front, so no query can forget it.
- `AIProvider` interface + `GeminiProvider` (default) in a Convex action using
  Gemini's native response-schema structured output; `GEMINI_API_KEY` in Convex
  env vars.
- Local CLI bridge (companion process + `codex` / `claude` / `agy` adapters) is
  **incremental, not blocking** — the API default works without it; add it when
  you want your subscription models.

**Core note-taking**
- File explorer (folder tree from `folderPath`; CRUD/move). *Depends on: setup.*
- Multi-tab editor (open/switch/close, unsaved indicator). *Depends on: setup.*
- Manual wiki-links (`[[link]]` autocomplete vs. node titles). *Depends on:
  explorer, editor.*
- Backlinks panel. *Depends on: wiki-links.*
- Search (title/full-text). *Depends on: explorer.*
- Static graph view (confirmed edges only). *Depends on: wiki-links.*

**Live collaboration**
- Presence (avatars + live cursors). *Depends on: setup, editor.*
- Real-time co-editing of note bodies. *Depends on: editor, presence.*
- GM/Player visibility + view toggle (server-enforced, §2d). *Depends on: setup.*

**Interactive graph** (§5)
- `rough.js` sketchy rendering. *Depends on: static graph view.*
- Force layout + drag. *Depends on: sketchy rendering.*
- Hover wobble. *Depends on: sketchy rendering.*
- Click-to-spotlight. *Depends on: sketchy rendering.*
- Meaningful colour (§4) applied to fills + edges. *Depends on: sketchy rendering.*

**AI-assisted organizing**
- "Analyze this note" (→ active AIProvider → structured suggestions). *Depends
  on: editor, setup.*
- Floating AI sticky-note panel. *Depends on: analyze call.*
- Diff panel (`+node` / `+edge` / `⚠ conflict`; fuzzy-matches to avoid dupes).
  *Depends on: analyze call, explorer.*
- Accept/reject + graph animation. *Depends on: diff panel, sketchy rendering.*
- AI Mode toggle (Organizer/Creative). *Depends on: AI panel.*
- Local CLI bridge + provider selection (companion process shelling out to
  `codex`/`claude`/`agy`; localhost transport; auto-detect + fall back to API
  when absent). *Depends on: analyze call.*

**Sessions & table QoL (now core)**
- Session node type + session view (active scene, NPCs on screen). *Depends on:
  diff panel, spotlight.*
- Initiative / turn-order tracker (ordered list referencing character nodes; HP;
  GM-only combatants hidden from players). *Depends on: session view, visibility.*
- Scene "reveal to players" — GM flips a `gm_only` node/edge to `shared` live and
  it pops into the players' graph/notes. *Depends on: visibility, live collab.*

**Typed relationships & polish**
- Edge styling by relation label (texture/label, not hue — see §4). *Depends on:
  static graph.*
- Graph filters (by type, folder, relation, visibility). *Depends on: static
  graph, explorer.*
- Structured per-type fields (character → Faction/Role/HP; faction →
  Leader/Territory). *Depends on: explorer, editor.*

**Later / flexible**
- Command palette. *Depends on: explorer, search.*
- Embeddings "related notes" (brute-force cosine or Convex vector component —
  see §2a). *Depends on: setup, explorer.*
- Timeline/session history view. *Depends on: session node type.*
- Markdown import/export (avoid lock-in / seed from existing world bibles).
  *Depends on: explorer.*

## 8. Suggested build order (a suggestion, not a mandate)

1. Convex setup + schema + auth/roles + the shared visibility-filter helper →
   file explorer → multi-tab editor → wiki-links → backlinks → search → static
   graph. Usable as a plain shared wiki.
2. Presence → real-time co-editing → GM/Player visibility. Now it's genuinely
   collaborative and secret-safe.
3. `rough.js` sketchy rendering → force layout + drag → hover/spotlight →
   meaningful colour. The graph becomes the fun part.
4. Analyze → AI sticky panel → diff panel → accept/reject animation. The
   differentiator.
5. Session view → initiative tracker → reveal-to-players. The at-the-table payoff.
6. Everything else (filters, structured fields, command palette, embeddings,
   timeline, import/export) whenever its deps exist — jump around freely.

## 9. Explicitly out of scope

**Not a virtual tabletop.** No battle maps, no token movement on a grid, no
grid/hex math, no fog-of-war, no dice-rolling engine. That's the Roll20/Foundry
space — a completely different (canvas/token-sync/image-layer) engineering
surface that would balloon this project. ACHA is the **wiki + live-session
companion**; combat/map play stays in whatever VTT the group already uses.

Also out of scope for now: mobile-native app (the web app is responsive; a
dedicated app can come later), public/multi-group sharing or a marketplace,
offline mode (Convex is online-first), true 3D graph view. Fine as future ideas;
they should not shape early architecture.
