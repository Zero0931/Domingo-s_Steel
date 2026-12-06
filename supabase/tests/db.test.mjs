// Database tests: runs ALL migrations in PGlite (real Postgres in WASM) with a
// minimal Supabase auth stub, then checks RLS, RPC rules and ledger invariants.
// Run: npm run test:db
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';

const here = dirname(fileURLToPath(import.meta.url));
const migrationsDir = join(here, '..', 'migrations');
const db = new PGlite();

const U = {
  owner: '00000000-0000-0000-0000-00000000000a',
  staff: '00000000-0000-0000-0000-00000000000b', // Main Branch
  staff2: '00000000-0000-0000-0000-00000000000c', // Branch 2
  viewer: '00000000-0000-0000-0000-00000000000d',
  nobody: '00000000-0000-0000-0000-00000000000e', // signed up, viewer by default
};

let L = {}; // location code -> id
let P = {}; // sku -> id

/** Run fn as a signed-in user inside a transaction that is always rolled back unless keep=true. */
async function as(user, fn, { keep = false } = {}) {
  let result;
  let error;
  await db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [user ?? '']);
    await tx.exec(user ? 'set local role authenticated' : 'set local role anon');
    try {
      result = await fn(tx);
    } catch (e) {
      error = e;
    }
    if (error || !keep) await tx.rollback();
  });
  if (error) throw error;
  return result;
}

async function rejects(promise, code) {
  await assert.rejects(promise, (e) => {
    assert.match(String(e.message), new RegExp(code), `expected ${code}, got: ${e.message}`);
    return true;
  });
}

const qty = async (sku, loc) => {
  const r = await db.query(
    'select on_hand::float as on_hand, reserved::float as reserved from public.stock_levels where product_id=$1 and location_id=$2',
    [P[sku], L[loc]],
  );
  return r.rows[0] ?? { on_hand: 0, reserved: 0 };
};

const items = (arr) => JSON.stringify(arr.map(([sku, q, extra = {}]) => ({ product_id: P[sku], qty: q, ...extra })));

before(async () => {
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create schema auth;
    create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}'::jsonb);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth, public to anon, authenticated;
    grant execute on function auth.uid() to anon, authenticated;
    alter default privileges in schema public grant select on tables to anon, authenticated;
  `);
  const files = readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort();
  for (const f of files) {
    try {
      await db.exec(readFileSync(join(migrationsDir, f), 'utf8'));
    } catch (e) {
      throw new Error(`Migration ${f} failed: ${e.message}`);
    }
  }
  const main = (await db.query(`select id from public.branches where code='MAIN'`)).rows[0].id;
  const br2 = (await db.query(`select id from public.branches where code='BR2'`)).rows[0].id;
  for (const [k, id] of Object.entries(U)) {
    await db.query(`insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)`, [
      id, `${k}@test.local`, JSON.stringify({ full_name: k }),
    ]);
  }
  await db.query(`update public.profiles set role='owner' where id=$1`, [U.owner]);
  await db.query(`update public.profiles set role='staff', branch_id=$2 where id=$1`, [U.staff, main]);
  await db.query(`update public.profiles set role='staff', branch_id=$2 where id=$1`, [U.staff2, br2]);
  for (const r of (await db.query('select id, code from public.locations')).rows) L[r.code] = r.id;
  for (const r of (await db.query('select id, sku from public.products')).rows) P[r.sku] = r.id;
});

test('seed: opening stock applied through ledger', async () => {
  assert.deepEqual(await qty('40-PT001', 'MAIN-WH-A'), { on_hand: 120, reserved: 0 });
  const r = await db.query('select count(*)::int c from public.profiles');
  assert.equal(r.rows[0].c, 5, 'profile auto-created for each auth user');
  const n = await db.query(`select role from public.profiles where id=$1`, [U.nobody]);
  assert.equal(n.rows[0].role, 'viewer', 'new sign-ups default to viewer');
});

test('anon cannot read anything', async () => {
  await rejects(as(null, (tx) => tx.query('select * from public.products')), 'permission denied');
  await rejects(as(null, (tx) => tx.query(`select public.receive_stock($1, $2::jsonb)`, [L['MAIN-STORE'], items([['40-PT001', 1]])])), 'permission denied');
});

test('viewer reads but cannot write', async () => {
  const rows = await as(U.viewer, (tx) => tx.query('select count(*)::int c from public.stock_movements'));
  assert.ok(rows.rows[0].c > 0);
  await rejects(as(U.viewer, (tx) => tx.query(`select public.receive_stock($1, $2::jsonb)`, [L['MAIN-STORE'], items([['40-PT001', 5]])])), 'NOT_ALLOWED');
  const upd = await as(U.viewer, (tx) => tx.query(`update public.products set price = 1 where sku='40-PT001'`));
  assert.equal(upd.affectedRows, 0);
});

test('staff: receive in own branch updates ledger and levels', async () => {
  await as(U.staff, async (tx) => {
    const id = (await tx.query(`select public.receive_stock($1, $2::jsonb, 'Supplier X', 'DR-1') id`, [
      L['MAIN-STORE'], items([['40-PT001', 10], ['40-PT001', 5], ['RF-RIB-040-RED', 2.5]]),
    ])).rows[0].id;
    const s = (await tx.query('select on_hand::float v from public.stock_levels where product_id=$1 and location_id=$2', [P['40-PT001'], L['MAIN-STORE']])).rows[0].v;
    assert.equal(s, 50, 'duplicates merged: 35 + 15');
    const mv = (await tx.query(`select balance_after::float b, created_by from public.stock_movements where ref_id=$1 and product_id=$2`, [id, P['40-PT001']])).rows[0];
    assert.equal(mv.b, 50);
    assert.equal(mv.created_by, U.staff);
  });
});

test('staff: cannot write to another branch, cannot touch tables directly', async () => {
  await rejects(as(U.staff, (tx) => tx.query(`select public.receive_stock($1, $2::jsonb)`, [L['BR2-STORE'], items([['40-PT001', 1]])])), 'NOT_ALLOWED');
  await rejects(as(U.staff, (tx) => tx.query(
    `insert into public.stock_movements (product_id, location_id, type, qty) values ($1, $2, 'receive', 999)`,
    [P['40-PT001'], L['MAIN-STORE']])), 'permission denied');
  await rejects(as(U.staff, (tx) => tx.query(`update public.stock_levels set on_hand = 9999`)), 'permission denied');
  const upd = await as(U.staff, (tx) => tx.query(`update public.profiles set role='owner' where id=$1`, [U.staff]));
  assert.equal(upd.affectedRows, 0, 'staff cannot promote self');
  const p = await as(U.staff, (tx) => tx.query(`update public.products set price = 1 where sku='40-PT001'`));
  assert.equal(p.affectedRows, 0, 'staff cannot edit products');
});

test('staff of Branch 2 sees only Branch 2 activity, but all stock levels', async () => {
  const mv = await as(U.staff2, (tx) => tx.query(
    `select count(*)::int c from public.stock_movements m join public.locations l on l.id=m.location_id where l.code not like 'BR2%'`));
  assert.equal(mv.rows[0].c, 0);
  const own = await as(U.staff2, (tx) => tx.query(`select count(*)::int c from public.stock_movements`));
  assert.ok(own.rows[0].c > 0);
  const lv = await as(U.staff2, (tx) => tx.query(`select count(distinct location_id)::int c from public.stock_levels`));
  assert.ok(lv.rows[0].c >= 4);
});

test('ledger is immutable even for owner/superuser', async () => {
  await rejects(as(U.owner, (tx) => tx.query(`update public.stock_movements set qty = 1`)), 'permission denied');
  await rejects(db.query(`update public.stock_movements set qty = 1 where id = 1`), 'LEDGER_IMMUTABLE');
  await rejects(db.query(`delete from public.stock_movements where id = 1`), 'LEDGER_IMMUTABLE');
});

test('order lifecycle: reserve, block over-commit, release, final', async () => {
  await as(U.staff, async (tx) => {
    // 40-PT005 has 12 at MAIN-STORE
    const o1 = (await tx.query(`select public.create_order($1, 'Juan', $2::jsonb) id`, [L['MAIN-STORE'], items([['40-PT005', 10]])])).rows[0].id;
    const total = (await tx.query('select total::float t from public.orders where id=$1', [o1])).rows[0].t;
    assert.equal(total, 7700);
    await tx.query(`select public.set_order_status($1, 'confirmed')`, [o1]);
    let lv = (await tx.query('select on_hand::float o, reserved::float r from public.stock_levels where product_id=$1 and location_id=$2', [P['40-PT005'], L['MAIN-STORE']])).rows[0];
    assert.deepEqual([lv.o, lv.r], [12, 10]);

    const o2 = (await tx.query(`select public.create_order($1, 'Maria', $2::jsonb) id`, [L['MAIN-STORE'], items([['40-PT005', 5]])])).rows[0].id;
    await tx.query('savepoint s1');
    await rejects(tx.query(`select public.set_order_status($1, 'confirmed')`, [o2]), 'INSUFFICIENT_STOCK');
    await tx.query('rollback to savepoint s1');

    await tx.query('savepoint s2');
    await rejects(tx.query(`select public.create_transfer($1, $2, $3::jsonb)`, [L['MAIN-STORE'], L['MAIN-WH-A'], items([['40-PT005', 5]])]), 'STOCK_RESERVED');
    await tx.query('rollback to savepoint s2');

    await tx.query('savepoint s3');
    await rejects(tx.query(`select public.set_order_status($1, 'released')`, [o2]), 'BAD_STATUS');
    await tx.query('rollback to savepoint s3');

    await tx.query(`select public.set_order_status($1, 'preparing')`, [o1]);
    await tx.query(`select public.set_order_status($1, 'released')`, [o1]);
    lv = (await tx.query('select on_hand::float o, reserved::float r from public.stock_levels where product_id=$1 and location_id=$2', [P['40-PT005'], L['MAIN-STORE']])).rows[0];
    assert.deepEqual([lv.o, lv.r], [2, 0]);

    await tx.query('savepoint s4');
    await rejects(tx.query(`select public.set_order_status($1, 'cancelled')`, [o1]), 'BAD_STATUS');
    await tx.query('rollback to savepoint s4');

    const hist = (await tx.query('select count(*)::int c from public.order_status_history where order_id=$1', [o1])).rows[0].c;
    assert.equal(hist, 4);
  });
});

test('cancel confirmed order frees reservation', async () => {
  await as(U.owner, async (tx) => {
    const o = (await tx.query(`select public.create_order($1, 'Pedro', $2::jsonb, null, 'delivery', 'Purok 1') id`, [L['MAIN-STORE'], items([['40-PT006', 9]])])).rows[0].id;
    await tx.query(`select public.set_order_status($1, 'confirmed')`, [o]);
    await tx.query(`select public.set_order_status($1, 'cancelled')`, [o]);
    const r = (await tx.query('select on_hand::float o, reserved::float r from public.stock_levels where product_id=$1 and location_id=$2', [P['40-PT006'], L['MAIN-STORE']])).rows[0];
    assert.deepEqual([r.o, r.r], [9, 0]);
  });
  await rejects(as(U.owner, (tx) => tx.query(`select public.create_order($1, 'X', $2::jsonb, null, 'delivery', '')`, [L['MAIN-STORE'], items([['40-PT006', 1]])])), 'INVALID_INPUT');
});

test('transfer: in transit then received; cancel returns stock; branch rules', async () => {
  await as(U.staff, async (tx) => {
    const t = (await tx.query(`select public.create_transfer($1, $2, $3::jsonb) id`, [L['MAIN-WH-A'], L['MAIN-STORE'], items([['40-PT001', 20]])])).rows[0].id;
    let a = (await tx.query('select on_hand::float v from public.stock_levels where product_id=$1 and location_id=$2', [P['40-PT001'], L['MAIN-WH-A']])).rows[0].v;
    assert.equal(a, 100);
    const st = (await tx.query('select status from public.transfers where id=$1', [t])).rows[0].status;
    assert.equal(st, 'in_transit');
    await tx.query(`select public.receive_transfer($1)`, [t]);
    const s = (await tx.query('select on_hand::float v from public.stock_levels where product_id=$1 and location_id=$2', [P['40-PT001'], L['MAIN-STORE']])).rows[0].v;
    assert.equal(s, 55);

    const t2 = (await tx.query(`select public.create_transfer($1, $2, $3::jsonb) id`, [L['MAIN-WH-A'], L['BR2-STORE'], items([['40-PT001', 30]])])).rows[0].id;
    await tx.query(`select public.cancel_transfer($1)`, [t2]);
    a = (await tx.query('select on_hand::float v from public.stock_levels where product_id=$1 and location_id=$2', [P['40-PT001'], L['MAIN-WH-A']])).rows[0].v;
    assert.equal(a, 100);
  });
  // Main staff ships to Branch 2; only Branch 2 (or owner) can receive.
  const t3 = await as(U.staff, async (tx) =>
    (await tx.query(`select public.create_transfer($1, $2, $3::jsonb) id`, [L['MAIN-WH-A'], L['BR2-STORE'], items([['40-PT001', 5]])])).rows[0].id, { keep: true });
  await rejects(as(U.staff, (tx) => tx.query(`select public.receive_transfer($1)`, [t3])), 'NOT_ALLOWED');
  const seen = await as(U.staff2, (tx) => tx.query('select count(*)::int c from public.transfers where id=$1', [t3]));
  assert.equal(seen.rows[0].c, 1, 'destination branch sees incoming transfer');
  await as(U.staff2, (tx) => tx.query(`select public.receive_transfer($1)`, [t3]), { keep: true });
  assert.equal((await qty('40-PT001', 'BR2-STORE')).on_hand, 25);
  await rejects(as(U.owner, (tx) => tx.query(`select public.receive_transfer($1)`, [t3])), 'BAD_STATUS');
  await rejects(as(U.staff, (tx) => tx.query(`select public.create_transfer($1, $1, $2::jsonb)`, [L['MAIN-WH-A'], items([['40-PT001', 1]])])), 'INVALID_INPUT');
});

test('production: roll consumed, roofing produced, over-consume blocked', async () => {
  await as(U.staff, async (tx) => {
    await tx.query(`select public.record_production($1, $2, 500, $3, 100)`, [L['MAIN-YARD'], P['COIL-PP-040-RED'], P['RF-RIB-040-RED']]);
    const coil = (await tx.query('select on_hand::float v from public.stock_levels where product_id=$1 and location_id=$2', [P['COIL-PP-040-RED'], L['MAIN-YARD']])).rows[0].v;
    const roof = (await tx.query('select on_hand::float v from public.stock_levels where product_id=$1 and location_id=$2', [P['RF-RIB-040-RED'], L['MAIN-YARD']])).rows[0].v;
    assert.deepEqual([coil, roof], [4300, 100]);
  });
  await rejects(as(U.staff, (tx) => tx.query(`select public.record_production($1, $2, 99999, $3, 1)`, [L['MAIN-YARD'], P['COIL-PP-040-RED'], P['RF-RIB-040-RED']])), 'INSUFFICIENT_STOCK');
});

test('adjust: sets to physical count, requires reason', async () => {
  await as(U.owner, async (tx) => {
    const d = (await tx.query(`select public.adjust_stock($1, $2, 7, 'Damaged in storm')::float d`, [L['MAIN-STORE'], P['40-PT003']])).rows[0].d;
    assert.equal(d, -11);
  });
  await rejects(as(U.owner, (tx) => tx.query(`select public.adjust_stock($1, $2, 7, '  ')`, [L['MAIN-STORE'], P['40-PT003']])), 'INVALID_INPUT');
  await rejects(as(U.owner, (tx) => tx.query(`select public.adjust_stock($1, $2, -1, 'x')`, [L['MAIN-STORE'], P['40-PT003']])), 'INVALID_INPUT');
});

test('bad input is rejected with INVALID_INPUT', async () => {
  const bad = [
    '[]',
    '{}',
    JSON.stringify([{ product_id: 'not-a-uuid', qty: 1 }]),
    JSON.stringify([{ product_id: P['40-PT001'], qty: 0 }]),
    JSON.stringify([{ product_id: P['40-PT001'], qty: 'abc' }]),
    JSON.stringify([{ product_id: P['40-PT001'], qty: -3 }]),
  ];
  for (const b of bad) {
    await rejects(as(U.owner, (tx) => tx.query(`select public.receive_stock($1, $2::jsonb)`, [L['MAIN-STORE'], b])), 'INVALID_INPUT');
  }
  await rejects(as(U.owner, (tx) => tx.query(`select public.receive_stock($1, $2::jsonb)`, [L['MAIN-STORE'], JSON.stringify([{ product_id: U.owner, qty: 1 }])])), 'NOT_FOUND');
});

test('cannot demote the last owner', async () => {
  await rejects(as(U.owner, (tx) => tx.query(`update public.profiles set role='viewer' where id=$1`, [U.owner])), 'LAST_OWNER');
});

test('invariant: stock_levels.on_hand equals ledger sum everywhere', async () => {
  const r = await db.query(`
    select count(*)::int c from public.stock_levels s
    where s.on_hand <> coalesce((select sum(qty) from public.stock_movements m
                                 where m.product_id = s.product_id and m.location_id = s.location_id), 0)`);
  assert.equal(r.rows[0].c, 0);
});
