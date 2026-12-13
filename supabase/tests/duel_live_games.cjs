// Local SQL authorization/CAS regression. No hosted connection or credentials.
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '../..');
const { PGlite } = require(path.join(root, '.expo/duel-db-qa/node_modules/@electric-sql/pglite'));
const db = new PGlite();
const migration = 'supabase/migrations/20261117182917_duel_live_games.sql';
const assertions = [];
function check(value, message) { assert.ok(value, message); assertions.push(message); }
async function asRole(role, user, sql, params = []) {
  await db.exec(`set role ${role}`);
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [user || '']);
  try { return (await db.query(sql, params)).rows[0]?.value; }
  finally { await db.exec('reset role'); }
}
const client = (user, sql, params) => asRole('authenticated', user, sql, params);
const service = (sql, params) => asRole('service_role', null, sql, params);
async function rejected(call, expected) {
  let message = '';
  try { await call(); } catch (e) { message = e.message; }
  check(message.includes(expected), `Denied ${expected}`);
}
(async () => {
  const original = await fs.readFile(path.join(root, 'supabase/tests/duel_unscored_game_flows.cjs'), 'utf8');
  await db.exec(/const bootstrap = `([\s\S]*?)`;/m.exec(original)[1]);
  await db.exec(`create role service_role nologin bypassrls;
    grant usage on schema public to service_role;
    create schema storage;
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);`);
  for (const name of ['20261106223109_duel_same_place_rooms.sql','20261113100206_duel_unscored_game_flows.sql',
    '20261114071017_duel_pause_rock_paper_woof.sql','20261114073746_duel_turn_development_flow.sql'])
    await db.exec(await fs.readFile(path.join(root, 'supabase/migrations', name), 'utf8'));
  const legacySql = await fs.readFile(path.join(root, 'supabase/tests/duel_turn_development_smoke.sql'), 'utf8');
  const before = (await db.exec(legacySql)).flatMap(r => r.rows ?? []).find(r => r.duel_turn_smoke)?.duel_turn_smoke;
  check(before?.passed, 'Existing turn and lobby regression passes before migration');
  const source = await fs.readFile(path.join(root, migration), 'utf8');
  await db.exec(source);
  const after = (await db.exec(legacySql)).flatMap(r => r.rows ?? []).find(r => r.duel_turn_smoke)?.duel_turn_smoke;
  check(after?.passed, 'Existing turn and lobby regression passes after migration');
  const ids = Array.from({ length: 5 }, () => crypto.randomUUID());
  const [a, b, outsider, dogA, dogB] = ids;
  await db.query('insert into auth.users(id) values($1),($2),($3)', [a, b, outsider]);
  await db.query('insert into public.profiles(id) values($1),($2),($3)', [a, b, outsider]);
  await db.query("insert into public.dogs(id,owner_id,name) values($1,$2,'A'),($3,$4,'B')", [dogA, a, dogB, b]);
  const room = (await client(a, 'select public.create_duel_room($1,$2) as value', [dogA, crypto.randomUUID()])).room;
  await client(b, 'select public.join_duel_room($1,$2) as value', [room.code, dogB]);
  const context = actor => service('select public.duel_live_context($1,$2) as value', [room.id, actor]);
  const commit = (actor, launch, revision, state, key = null) => service('select public.duel_live_commit($1,$2,$3,$4,$5::jsonb,$6) as value',
    [room.id, actor, launch, revision, JSON.stringify(state), key]);
  await rejected(() => context(a), 'DUEL_LIVE_INACTIVE');
  await rejected(() => client(a, 'select public.duel_live_context($1,$2) as value', [room.id, a]), 'permission denied');
  await rejected(() => asRole('anon', null, 'select public.duel_live_context($1,$2) as value', [room.id, a]), 'permission denied');
  await rejected(() => client(a, 'select state as value from private.duel_live_matches'), 'permission denied');
  await rejected(() => client(a, 'select public.duel_live_commit($1,$2,$3,0,$4::jsonb,null) as value',
    [room.id, a, crypto.randomUUID(), '{}']), 'permission denied');
  const grants = (await db.query(`select has_table_privilege('authenticated','private.duel_live_matches','INSERT') as insert,
    has_table_privilege('authenticated','private.duel_live_matches','UPDATE') as update,
    has_table_privilege('authenticated','private.duel_live_commits','SELECT') as commits,
    (select public from storage.buckets where id='duel-live-evidence') as public_bucket`)).rows[0];
  check(Object.values(grants).every(v => v === false), 'Clients cannot write verdicts/read private commits or publicly fetch evidence');
  let lastLaunch;
  for (const game of ['one-more', 'just-right', 'pawrange']) {
    await client(a, 'select public.reset_duel_round($1) as value', [room.id]);
    await client(a, 'select public.set_duel_ready($1,true) as value', [room.id]);
    await client(b, 'select public.set_duel_ready($1,true) as value', [room.id]);
    await client(a, 'select public.select_duel_game($1,$2) as value', [room.id, game]);
    await client(a, 'select public.start_duel_room($1) as value', [room.id]);
    const ctx = await context(a), launch = ctx.seed.launchId;
    check(ctx.seed.gameId === game && ctx.state === null && ctx.seed.players.length === 2, `${game}: room launch and owned players seed the match`);
    await rejected(() => context(outsider), 'DUEL_LIVE_NOT_MEMBER');
    const state = { ...ctx.seed, rulesVersion: 'duel-live-v1', matchId: crypto.randomUUID(), turnId: crypto.randomUUID(),
      revision: 1, mode: 'ai', phase: 'preparing', activeUserId: a, internal: { targets: [3,4,5] } };
    const first = await commit(a, launch, 0, state);
    check(first.matchId === state.matchId, `${game}: first service commit initializes match`);
    const raced = await commit(b, launch, 0, { ...state, matchId: crypto.randomUUID(), mode: 'dev' });
    check(raced.matchId === state.matchId && raced.mode === 'ai', `${game}: racing initial load converges on first mode and state`);
    check((await context(b)).state.matchId === state.matchId, `${game}: both participants load the same state`);
    if (lastLaunch) await rejected(() => commit(a, lastLaunch, 1, { ...state, revision: 2 }), 'DUEL_LIVE_STALE_LAUNCH');
    const next = { ...state, revision: 2, phase: 'countdown' };
    await commit(a, launch, 1, next, `${game}:prepare`);
    check((await commit(a, launch, 1, next, `${game}:prepare`)).revision === 2, `${game}: repeated commit is idempotent`);
    await rejected(() => commit(a, launch, 1, { ...next, phase: 'playing' }, `${game}:prepare`), 'DUEL_LIVE_IDEMPOTENCY_CONFLICT');
    await rejected(() => commit(b, launch, 1, { ...next, phase: 'playing' }), 'DUEL_LIVE_STALE');
    await rejected(() => commit(a, launch, 2, { ...next, revision: 3, mode: 'dev' }), 'DUEL_LIVE_MODE_LOCKED');
    await rejected(() => commit(a, launch, 2, { ...next, revision: 3, mode: null }), 'DUEL_LIVE_INVALID_STATE');
    await rejected(() => commit(a, launch, 2, { ...next, revision: 3, players: [{ ...next.players[0], dogId: dogB }, next.players[1]] }), 'DUEL_LIVE_INVALID_PLAYERS');
    await rejected(() => commit(outsider, launch, 2, { ...next, revision: 3 }), 'DUEL_LIVE_NOT_MEMBER');
    await db.query('update public.dogs set owner_id=$1 where id=$2', [outsider, dogB]);
    await rejected(() => context(a), 'DUEL_LIVE_INVALID_PLAYERS');
    await db.query('update public.dogs set owner_id=$1 where id=$2', [b, dogB]);
    lastLaunch = launch;
  }
  await db.query("update public.duel_rooms set expires_at=clock_timestamp()-interval '1 second' where id=$1", [room.id]);
  await rejected(() => context(a), 'DUEL_LIVE_INACTIVE');
  const report = { passed: true, assertions, count: assertions.length, migration,
    sha256: crypto.createHash('sha256').update(source).digest('hex'), engine: 'PGlite', hostedTested: false,
    legacyBefore: before.assertions?.length ?? before.assertions, legacyAfter: after.assertions?.length ?? after.assertions };
  const out = path.join(root, 'docs/qa/duel-live-2026-11-17');
  await fs.mkdir(out, { recursive: true });
  await fs.writeFile(path.join(out, 'sql-checks.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ passed: true, assertions: assertions.length, engine: report.engine, hostedTested: false }));
})().catch(e => { console.error(e.message); process.exitCode = 1; }).finally(() => db.close());
