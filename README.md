# Doming's Steel Trading — Inventory (Demo)

Real-time inventory for PVC, Roll (raw coil) and Roofing across branches and warehouses.

## Run
```
npm install
cp .env.example .env.local   # Supabase URL + anon key
npm run dev
```

## Demo mode
With no Supabase env vars the app runs a built-in demo (sample data saved in the browser, one-tap Owner / Staff / Viewer login). This is what is deployed on Vercel for now.

## Database (Supabase)
1. Create a Supabase project.
2. Run `supabase/migrations/0001_schema.sql` → `0002_rls.sql` → `0003_rpc.sql` → `0004_seed.sql` in the SQL editor.
3. Run `supabase/seed_demo_users.sql` once (creates owner / staff / viewer demo logins).
4. Put the project URL and anon key in `.env.local` (and in Vercel env vars when deploying).

## Check before commit / deploy
```
npm run check
```
Typecheck, lint, unit tests, database tests (PGlite), production build.

See `CLAUDE.md` for the full project rules and data model.
