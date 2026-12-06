# CLAUDE.md — Doming's Steel Trading · Inventory Management System

Read this whole file before changing anything. It is the source of truth for context, rules and decisions.

## 1. Context
- **Client:** Doming's Steel Trading — "Roofings & Metal Works Specialized". Brand name is **Doming's Steel Trading** (matches the logo; not "Domingo's").
- **Business:** large; multiple branches and warehouses. **Demo scope = one branch (Main Branch)**, but data model and UI already support many branches/locations. A sample "Branch 2" exists to prove it.
- **Goal:** give the owner accurate, real-time answers to: *What do I have? Where is it? Where is it going? How did it move? How are orders being handled?* — without making the system complicated.
- **Tracked categories (demo):** `pvc` (PVC partition/flooring panels), `roll` (raw coil — raw material), `roofing` (finished sheets, made from rolls).
- **Product data is SAMPLE** (`is_sample = true`), taken from the client's Facebook posters (PVC Partition 40-PT001/003/004/005/006 and PVC Flooring FL001–FL004: 290 cm long, 40/33 cm wide, ₱770). Roll and roofing specs are placeholders. The owner will give the real item list after the meeting → load it via **Settings → Products → Import CSV** (template button there).

### Open questions for the owner (update when answered)
- Units: are rolls tracked by **kg**, **linear meters** or **per roll**? Roofing sold per **sheet** or **linear meter**? (Unit is per-product, so any answer works.)
- Real SKUs / naming, gauges, colors, thicknesses.
- How many branches/warehouses, and their names.
- Who records what (cashier, warehouse staff, delivery)? Does release need approval?
- Do they need purchase orders to suppliers, customer accounts/credit, or cost (not only selling price)?

## 2. Tech stack (and why)
| Layer | Choice | Why |
|---|---|---|
| UI | React 18 + TypeScript + Vite 5 | Small, fast SPA |
| Styling | **Tailwind CSS v3** (NOT v4) | v4 requires Safari 16.4+/Chrome 111+; v3 works on older phones |
| Old browsers | `@vitejs/plugin-legacy` (Chrome ≥64, Safari/iOS ≥12, Samsung ≥9) + `modernPolyfills` | Owner/staff may use old Android phones |
| Data | Supabase (Postgres, Auth, RLS, Realtime) | Real RLS + live updates |
| Fetching | TanStack Query v5 | Cache, retries, loading/error states |
| Forms | Zod | Validation with short messages |
| Icons | lucide-react | Tree-shaken |
| Hosting | Vercel (`vercel.json` SPA rewrite) | — |

Env vars (`.env.local`, see `.env.example`): `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (publishable/anon key only — **never** the service_role key in the frontend). Without them the app runs in demo mode (see 2b).

## 2b. Demo mode (no database)
- If `VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY` are missing (or `VITE_DEMO=1`), the app runs in **demo mode**: `src/lib/supabase.ts` swaps in `src/demo/client.ts`, a small stand-in for the Supabase client covering only the calls this app makes.
- `src/demo/engine.ts` = TypeScript port of the SQL trigger + RPC rules; `src/demo/seed.ts` = same sample data as `0004_seed.sql` plus back-dated activity; `src/demo/store.ts` keeps state in memory + `localStorage` (`dst-demo-v1`), syncs across tabs.
- Login is one tap: Owner / Staff / Viewer. "Reset demo data" in the sidebar / More sheet.
- Data lives **only in that browser**. Different devices don't share data; "Live" only updates across tabs on one device.
- To go live: set the two env vars on Vercel and redeploy → real Supabase mode, demo code unused.
- **Rule:** any change to SQL rules/RPCs (`0001`/`0003`) must be mirrored in `src/demo/engine.ts` and covered in `src/demo/demo.test.ts` (same scenarios as `supabase/tests/db.test.mjs`).

## 3. Data model (ledger-first)
**Rule: stock quantities change ONLY by inserting rows into `stock_movements`.** A trigger (`private.apply_stock_movement`) applies each row to `stock_levels`, sets `balance_after`, and refuses to go below 0 or below reserved qty.

- `branches` → `locations` (type `store` | `warehouse` | `yard`)
- `profiles` (1:1 with `auth.users`; `role` = `owner` | `staff` | `viewer`; `branch_id`). New sign-ups become **viewer** automatically.
- `products` (sku, category, subtype, finish, length_cm, width_cm, thickness_mm, gauge, **unit** per product, price, reorder_level, `specs jsonb` for unknown specs, is_sample, is_active)
- `stock_levels` (product × location: `on_hand`, `reserved`; available = on_hand − reserved). Never written directly.
- `stock_movements` — append-only ledger. Types: `receive`, `sale_release`, `transfer_out`, `transfer_in`, `production_consume`, `production_output`, `adjust`, `return`. UPDATE/DELETE blocked by trigger (`LEDGER_IMMUTABLE`), even for superuser.
- `receipts` + `receipt_items` (supplier deliveries)
- `orders` + `order_items` + `order_status_history`
  - `pending → confirmed` (**reserves** stock) `→ preparing → ready → released` (**deducts** stock). Any non-final → `cancelled` (frees reservation). `released`/`cancelled` are final.
  - The allowed transitions live in SQL (`set_order_status`) **and** `NEXT_ORDER_STATUS` in `src/lib/format.ts` — keep them identical.
- `transfers` + `transfer_items`: `draft → in_transit` (deducts source) `→ received` (adds destination). Cancel in-transit returns stock to source.
- `production_runs`: Roll → Roofing. Consumes input, produces output at one location.

### RPCs (the ONLY write path for stock) — `supabase/migrations/0003_rpc.sql`
`receive_stock`, `create_order`, `set_order_status`, `create_transfer` (ships by default), `ship_transfer`, `receive_transfer`, `cancel_transfer`, `record_production`, `adjust_stock` (sets to physical count, reason required).
All are `SECURITY DEFINER`, `set search_path = ''`, one transaction each, lock rows with `FOR UPDATE`, and raise errors as `message = CODE`, `detail = human text`:
`NOT_ALLOWED`, `INVALID_INPUT`, `NOT_FOUND`, `BAD_STATUS`, `INSUFFICIENT_STOCK`, `STOCK_RESERVED`, `LEDGER_IMMUTABLE`, `LAST_OWNER`. The UI maps these in `src/lib/errors.ts` — add new codes in both places.

### Row Level Security — `0002_rls.sql`
- RLS **enabled on every table**. `anon` has no access at all.
- Helpers in schema `private` (not exposed by the API): `user_role()`, `user_branch()`, `location_branch()`, `can_read_location()`, `can_write_location()`.
- **Owner:** reads everything; edits branches/locations/products/profiles directly; records stock anywhere (via RPC).
- **Staff:** reads catalog + all stock levels; reads activity (movements, orders, receipts, transfers, production) only for their branch (transfers: if either end is their branch); records stock only at their branch's locations.
- **Viewer:** reads everything, writes nothing.
- Ledger/document tables have **no** INSERT/UPDATE/DELETE policies; table privileges are revoked from `authenticated`. Only catalog tables (branches, locations, products, profiles) are directly writable, and only by owner via policy.
- At least one owner must always exist (`LAST_OWNER` trigger).

## 4. Project layout
```
supabase/migrations/0001_schema.sql   tables, enums, triggers
supabase/migrations/0002_rls.sql      helpers + policies + grants
supabase/migrations/0003_rpc.sql      stock RPCs + grants + realtime publication
supabase/migrations/0004_seed.sql     SAMPLE branches/locations/products/opening stock
supabase/seed_demo_users.sql          demo logins (Supabase only; run once)
supabase/tests/db.test.mjs            DB tests on PGlite (real Postgres in WASM)
src/lib/        supabase client, auth, scope (branch), queries, realtime, errors, format, csv
src/components/ AppShell (sidebar/top bar/bottom nav/FAB), ErrorBoundary, Toast, ui.tsx, ItemsEditor
src/pages/      Dashboard, Stock, Product, Orders, Order, NewOrder, Transfers, NewTransfer,
                Receive, Production, Adjust, Moves, Settings, Login, System (setup/no-access/404)
src/types/db.ts hand-written row types — keep in sync with SQL
```

## 5. RULES

### 5.1 Mandatory bug check before ANY commit, migration or deploy
Before committing, applying a migration, or deploying, you MUST:
1. Run `npm run check` (= `tsc --noEmit` → `eslint --max-warnings 0` → `vitest run` (unit + demo engine) → `node --test supabase/tests/db.test.mjs` → `vite build`). **All must pass.** Never commit/deploy with a failing step, and never skip or weaken a test to make it pass.
2. After any SQL change: add/adjust a case in `supabase/tests/db.test.mjs` covering it (RLS denial, RPC rule, invariant). On the real project also run Supabase **security + performance advisors** and fix new warnings.
3. Re-read your own diff for: unhandled promise/error paths, missing loading/empty/error states, role checks in UI matching RLS, text that can overflow (long names, big numbers) at **360 px** width, and anything that could double-submit.
4. Keep `src/types/db.ts`, `NEXT_ORDER_STATUS`, and `errors.ts` codes in sync with SQL.
5. Report honestly what was verified and what was not.
Commit only when the user asks.

### 5.2 Data integrity
- Never write to `stock_levels` directly; never update/delete `stock_movements`. Corrections = `adjust_stock` (new ledger row with a reason).
- Every new stock-changing action = a new RPC with role/branch check (`private.assert_can_write`), row locks, coded errors, and tests.
- Invariant (tested): `stock_levels.on_hand == SUM(stock_movements.qty)` per product × location.
- PostgREST returns `numeric` as strings → normalize with `Number()` in `queries.ts`.
- PostgREST caps responses at 1000 rows → use `fetchAll()` for full lists.

### 5.3 Error handling (no blank screens, ever)
- Root `ErrorBoundary` + one per route (reset on navigation), with "Try again" / "Home"; chunk-load errors offer "Reload".
- Every query view uses `QueryState` (skeleton → error with Retry → empty → data).
- Every mutation shows a toast on success and a mapped message on error (`errorText`). Buttons disable while pending.
- Network errors are retried (max 2); permission/validation errors are not. Expired session → sign out to login.
- Offline banner in the header; "Live" dot shows realtime status.
- Unknown/missing config → setup screen; signed in without profile/role → "No access yet" screen.

### 5.4 UI rules
- **Mobile first.** Bottom tab bar + floating "+" (only on browse screens so it never covers a form's submit bar) on phones; sidebar on ≥768 px. Tap targets ≥ 44 px. Inputs are 16 px (no iOS zoom).
- **No overlapping text:** every flex child holding text gets `min-w-0` + `truncate` (or wraps); numbers/badges get `flex-none`. Lists are cards, not wide tables.
- **Old-browser safe CSS:** do NOT use flex `gap` (Safari < 14.1) — use `space-x/space-y` or grid `gap`; do NOT use the `inset-*` utilities — use `top-0 left-0 right-0 bottom-0`; avoid `aspect-ratio`, `dvh`, `:has()`.
- **Animations:** CSS only, `transform`/`opacity` only, 150–250 ms (bars 500 ms). Defined in `tailwind.config.js` (`fade-in`, `slide-up`, `shimmer`, `pulse-dot`). Global `prefers-reduced-motion` kill-switch in `index.css`. No animation libraries.
- **Copy:** short labels, no explanatory paragraphs. One short line at most where something truly needs it.
- Brand: deep red `brand-700` (#8f1212), steel greys, yellow accent; category colors PVC blue, Roll orange, Roofing green.
- Money: `peso()` (₱, en-PH). Quantities: `qty(n, unit)`. Doc numbers: `SO-00001`, `TR-00001`.

### 5.5 Security
- Frontend only ever holds the anon/publishable key. Never put the service_role key in code or Vercel env for the frontend.
- New tables: enable RLS in the same migration; write policies; add a test that a wrong role is denied.
- `SECURITY DEFINER` functions must `set search_path = ''` and fully qualify names.
- CSV export escapes formula injection (`=`, `+`, `-`, `@`).

## 6. Setup / run
```
npm install
cp .env.example .env.local        # fill in Supabase URL + anon key
npm run dev
npm run check                     # full bug check
```
Database: apply `supabase/migrations/0001…0004` in order (Supabase SQL editor or MCP `apply_migration`), then run `supabase/seed_demo_users.sql` once.
Demo logins (change passwords): `owner@doming.demo / DemoOwner#2026`, `staff@doming.demo / DemoStaff#2026`, `viewer@doming.demo / DemoViewer#2026`.

## 7. Status
- 2026-12-07: Full app written; all checks pass locally (DB tested on PGlite). **Supabase project not yet created** (user's choice).
- 2026-12-07: Added demo mode (no DB) and deployed it to Vercel for the owner demo. Next: create Supabase project, apply migrations, run advisors, seed users, set Vercel env vars, redeploy.
