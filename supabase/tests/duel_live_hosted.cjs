// Explicit opt-in hosted smoke. Creates only ephemeral anonymous QA accounts,
// uses the app room API, and deletes its own fixtures in finally.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const syncFs = require('node:fs');
const path = require('node:path');
const { parseEnv } = require('node:util');
const crypto = require('node:crypto');
const ts = require('typescript');
const { createClient } = require('@supabase/supabase-js');
const WebSocket = require('ws');

const root = path.resolve(__dirname, '../..');
const projectRef = 'ytitmpodghiehzlmrhte';
const output = path.join(root, 'docs/qa/duel-live-deploy-2026-11-17');
const fixturePath = path.join(output, 'hosted-fixtures.json');
const reportPath = path.join(output, 'hosted-smoke.json');
const runId = crypto.randomUUID();
const fixture = { projectRef, runId, users: [], rooms: [], cleaned: false };
const report = { projectRef, runId, startedAt: new Date().toISOString(), actualAppRoomApi: true,
  actualHostedDatabase: true, mode: 'ai', checks: [], games: [], realtime: [], provider: null,
  limitations: ['No camera images sent; this checks provider setup, not physical-dog recognition or scoring.',
    'Two ordinary app sessions run in Node; physical iPhone camera and lifecycle checks remain necessary.'],
  cleanup: [], passed: false };
const actors = [], sockets = new Set();
let admin, url, publicKey, parseDuelLive, heartbeat, saveQueue = Promise.resolve();
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const safeError = error => ({ name: error?.name || 'Error',
  code: error?.code || (/DUEL_[A-Z_]+/.exec(error?.message || '') || [])[0] || null,
  message: String(error?.message || error).replace(/eyJ[A-Za-z0-9_.-]+/g, '[redacted]').slice(0, 300) });
function check(value, name) { assert.ok(value, name); report.checks.push(name); }
async function persist() {
  saveQueue = saveQueue.then(async () => { await fs.mkdir(output, { recursive: true });
    await fs.writeFile(fixturePath, JSON.stringify(fixture, null, 2));
    await fs.writeFile(reportPath, JSON.stringify(report, null, 2)); });
  return saveQueue;
}
async function waitFor(predicate, label, timeout = 20000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) { if (predicate()) return; await sleep(100); }
  throw new Error(`Timed out: ${label}`);
}
function client(key) { return createClient(url, key, { auth: { persistSession: false,
  autoRefreshToken: false, detectSessionInUrl: false }, realtime: { transport: WebSocket } }); }
async function http(actor, roomId, command = { action: 'get' }, turnId, extra = {}) {
  const response = await fetch(`${url}/functions/v1/duel-live`, { method: 'POST',
    headers: { apikey: publicKey, 'Content-Type': 'application/json', ...(actor ? { Authorization: `Bearer ${actor.token}` } : {}) },
    body: JSON.stringify({ roomId, mode: 'ai', command, ...(turnId ? { turnId } : {}), ...extra }),
    signal: AbortSignal.timeout(25000) });
  const body = await response.json();
  return { status: response.status, body };
}
async function live(actor, roomId, command = { action: 'get' }, turnId) {
  const result = await http(actor, roomId, command, turnId);
  if (result.status !== 200) throw new Error(`${command.action}: ${result.body.error || `HTTP_${result.status}`}`);
  return parseDuelLive(result.body.snapshot, roomId, actor.userId, 'ai');
}
async function denied(actor, roomId, command, turnId, code, extra) {
  const result = await http(actor, roomId, command, turnId, extra);
  check(result.status >= 400 && result.body.error === code, `Rejected ${code} (${command.action})`);
}
function same(a, b, label) {
  assert.deepEqual({ ...a, serverNow: 0 }, { ...b, serverNow: 0 }, label); report.checks.push(label);
}
async function subscribe(actor, roomId) {
  const events = [], statuses = [];
  const channel = actor.client.channel(`duel-live-smoke:${runId}:${roomId}`, {
    config: { postgres_changes_options: { wait: true, timeout: 15000 } } })
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'duel_rooms', filter: `id=eq.${roomId}` }, payload => {
      const item = { roomId: payload.new.id, revision: payload.new.revision, phase: payload.new.phase };
      events.push(item); report.realtime.push(item);
    }).subscribe(status => statuses.push(status));
  await waitFor(() => statuses.includes('SUBSCRIBED') || statuses.includes('CHANNEL_ERROR') || statuses.includes('TIMED_OUT'), 'Realtime subscription', 22000);
  check(statuses.includes('SUBSCRIBED'), 'Authenticated guest Realtime subscribed');
  return { channel, events };
}
async function updated(subscription, actor, roomId, label) {
  const room = await actor.api.get(roomId);
  await waitFor(() => subscription.events.some(event => event.revision >= room.room.revision), label);
  check(true, label);
}
async function providerHandshake(actor, state) {
  const started = Date.now();
  const result = await new Promise(resolve => {
    let done = false;
    const ws = new WebSocket(`${url.replace(/^https:/, 'wss:')}/functions/v1/duel-live`);
    sockets.add(ws);
    const end = value => { if (done) return; done = true; clearTimeout(timer);
      if (ws.readyState === WebSocket.OPEN) { ws.send(JSON.stringify({ type: 'close' })); ws.close(); }
      else ws.terminate();
      sockets.delete(ws); resolve(value); };
    const timer = setTimeout(() => end({ passed: false, code: 'CLIENT_SETUP_TIMEOUT' }), 25000);
    ws.on('open', () => ws.send(JSON.stringify({ type: 'auth', accessToken: actor.token, roomId: state.roomId, turnId: state.turnId })));
    ws.on('message', raw => {
      let message; try { message = JSON.parse(raw.toString()); } catch { return end({ passed: false, code: 'INVALID_WS_JSON' }); }
      if (message.type === 'error') end({ passed: false, code: message.code });
      if (message.type === 'ready') {
        try { const snapshot = parseDuelLive(message.snapshot, state.roomId, actor.userId, 'ai');
          assert.equal(snapshot.turnId, state.turnId); assert.equal(snapshot.records.length, 0);
          assert.ok(message.epoch); end({ passed: true, code: 'GEMINI_SETUP_READY', phase: snapshot.phase });
        } catch (error) { end({ passed: false, code: 'INVALID_WS_SNAPSHOT', error: safeError(error) }); }
      }
    });
    ws.on('error', () => end({ passed: false, code: 'CLIENT_WS_ERROR' }));
    ws.on('close', () => end({ passed: false, code: 'CLOSED_BEFORE_READY' }));
  });
  report.provider = { ...result, durationMs: Date.now() - started, imagesSent: 0,
    modelConfiguredInDeployment: 'gemini-3.8-live', authenticatedAppSocket: true };
  await persist();
  console.log(JSON.stringify({ event: 'provider_setup', ...report.provider }));
}

async function main() {
  assert.ok(process.argv.includes('--deployed'), 'Explicit --deployed flag required');
  assert.ok(process.argv.includes('--allow-provider-handshake'), 'Explicit --allow-provider-handshake flag required');
  const env = parseEnv(await fs.readFile(path.join(root, '.env'), 'utf8'));
  url = env.EXPO_PUBLIC_SUPABASE_URL;
  publicKey = env.EXPO_PUBLIC_SUPABASE_ANON_KEY || env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  assert.equal(new URL(url).hostname, `${projectRef}.supabase.co`, 'Refuse unexpected Supabase project');
  assert.ok(publicKey && env.SUPABASE_SECRET_KEY, 'Public client key and scoped fixture-cleanup server key required');
  admin = client(env.SUPABASE_SECRET_KEY);
  const probe = await admin.auth.admin.getUserById(crypto.randomUUID());
  check(probe.error?.status === 404, 'Cleanup administrator credential verified using nonexistent random UUID');
  require.extensions['.ts'] = (module, filename) => {
    if (!filename.startsWith(root + path.sep)) throw new Error('Refuse loading external TypeScript fixture');
    module._compile(ts.transpileModule(syncFs.readFileSync(filename, 'utf8'), { compilerOptions: {
      target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText, filename);
  };
  const apiFile = path.join(root, 'src/features/game/flow/duelRoomApi.ts');
  report.appApiSha256 = crypto.createHash('sha256').update(await fs.readFile(apiFile)).digest('hex');
  const { DuelRoomApi } = require(apiFile);
  ({ parseDuelLive } = require(path.join(root, 'src/features/game/duel/duelLiveClient.ts')));
  await denied(null, crypto.randomUUID(), { action: 'get' }, null, 'DUEL_LIVE_AUTH_REQUIRED');
  for (const role of ['host', 'guest', 'outsider']) {
    const app = client(publicKey);
    const auth = await app.auth.signInAnonymously({ options: { data: { duel_live_qa_run: runId } } });
    if (auth.error) throw new Error(`Anonymous auth: ${auth.error.code || auth.error.status}`);
    const actor = { role, client: app, token: auth.data.session.access_token, userId: auth.data.user.id, api: new DuelRoomApi(app) };
    actors.push(actor); fixture.users.push({ role, userId: actor.userId, dogId: null }); await persist();
    check(auth.data.user.is_anonymous, `${role} is an ordinary anonymous app user`);
    const boot = await app.rpc('bootstrap_user_profile'); if (boot.error) throw new Error(`Bootstrap: ${boot.error.code}`);
    const name = `Duel Live QA ${role} ${runId.slice(0, 8)}`;
    const dog = await app.rpc('create_dog_profile', { dog_name: name, dog_gender_value: 'unknown', dog_birthday: null,
      dog_age_years: 3, dog_breed: 'QA fixture', dog_owned_since: null, dog_adoption_date: null,
      dog_obedience_level: 'beginner', dog_energy_level: 'moderate', goal_keys: [], existing_skill_ids: [],
      target_skill_ids: [], concern_keys: [], concern_other_note: null });
    if (dog.error) throw new Error(`Dog onboarding: ${dog.error.code}`);
    check(dog.data.owner_id === actor.userId && dog.data.name === name, `${role} dog onboarding succeeded`);
    actor.dogId = dog.data.id; fixture.users.at(-1).dogId = dog.data.id; await persist();
  }
  const [host, guest, outsider] = actors;
  for (const gameId of ['one-more', 'just-right', 'pawrange']) {
    const game = { gameId, passed: false }; report.games.push(game);
    let roomId, sub;
    try {
      const requestId = crypto.randomUUID(), created = await host.api.create(host.dogId, requestId);
      roomId = created.room.id; fixture.rooms.push(roomId); game.roomId = roomId; await persist();
      check((await host.api.create(host.dogId, requestId)).room.id === roomId, `${gameId}: Create retry idempotent`);
      check((await guest.api.join(created.room.code.toLowerCase(), guest.dogId)).players.length === 2, `${gameId}: Join binds second participant`);
      check((await guest.api.join(created.room.code, guest.dogId)).players.length === 2, `${gameId}: Join retry retains two seats`);
      heartbeat = setInterval(() => { void Promise.allSettled([host.api.heartbeat(roomId), guest.api.heartbeat(roomId)]); }, 20000);
      await host.api.ready(roomId, true);
      check((await guest.api.ready(roomId, true)).room.phase === 'selecting', `${gameId}: Both ready opens selection`);
      await host.api.select(roomId, gameId);
      check((await host.api.start(roomId)).room.phase === 'playing', `${gameId}: Start launches selected game`);
      let a = await live(host, roomId), b = await live(guest, roomId);
      const firstActor = a.activeUserId === host.userId ? host : guest;
      const firstObserver = firstActor === host ? guest : host;
      same(a, b, `${gameId}: Both clients receive identical initial match`);
      check(a.gameId === gameId && a.mode === 'ai' && a.records.length === 0 && a.players.every(p => p.score === 0), `${gameId}: Initial state has no invented verdict or score`);
      check(!JSON.stringify(a).includes('internal') && !JSON.stringify(a).includes('apiKey'), `${gameId}: Snapshot omits private state`);
      await denied(outsider, roomId, { action: 'get' }, null, 'DUEL_LIVE_NOT_MEMBER');
      await denied(host, roomId, { action: 'get' }, null, 'DUEL_LIVE_DEV_DISABLED', { mode: 'dev' });
      await denied(host, roomId, { action: 'dev_observation', observation: {} }, a.turnId, 'DUEL_LIVE_DEV_DISABLED');
      await denied(host, roomId, { action: 'get', verdict: 'success' }, null, 'DUEL_LIVE_INVALID_REQUEST');
      const direct = await host.client.rpc('duel_live_context', { target_room_id: roomId, actor_id: host.userId });
      check(!!direct.error, `${gameId}: App role cannot invoke service context RPC`);
      const forged = await host.client.rpc('duel_live_commit', { target_room_id: roomId, actor_id: host.userId,
        target_launch_id: a.launchId, expected_revision: a.revision, next_state: {}, request_key: null });
      check(!!forged.error, `${gameId}: App role cannot commit forged verdict`);
      sub = await subscribe(guest, roomId);
      if (gameId === 'one-more') {
        await providerHandshake(firstActor, a);
        a = await live(host, roomId);
      }
      if (gameId === 'just-right') {
        check(a.config.targetSeconds >= 3 && a.config.targetSeconds <= 8, 'Just Right exposes a server-selected target before play');
        a = await live(host, roomId, { action: 'configure', stance: 'down' }, a.turnId);
        check(a.config.stance === 'down', 'Just Right host stance configuration persists');
        await updated(sub, guest, roomId, 'Just Right configuration triggers real Realtime update');
      }
      if (gameId !== 'pawrange') {
        const first = await http(firstActor, roomId, { action: 'prepare', ...(gameId === 'one-more' ? { choice: 'sit' } : {}) }, a.turnId);
        if (first.body.error === 'DUEL_LIVE_AI_UNAVAILABLE') {
          game.providerBlocked = 'DUEL_LIVE_AI_UNAVAILABLE';
        } else {
          check(first.status === 200, `${gameId}: Actor preparation accepted`);
          a = parseDuelLive(first.body.snapshot, roomId, firstActor.userId, 'ai');
          a = await live(firstObserver, roomId, { action: 'prepare', ...(gameId === 'one-more' ? { choice: 'down' } : {}) }, a.turnId);
          check(a.players.every(p => p.ready), `${gameId}: Both preparation statuses synchronize`);
          a = await live(firstActor, roomId, { action: 'cancel' }, a.turnId);
          check(!a.players.find(p => p.userId === firstActor.userId).ready, `${gameId}: Actor cancellation persists`);
          await updated(sub, guest, roomId, `${gameId}: Preparation/cancellation triggers Realtime`);
          same(a, await live(guest, roomId), `${gameId}: Guest reload restores same latest state`);
        }
      } else {
        await denied(firstObserver, roomId, { action: 'skip' }, a.turnId, 'DUEL_LIVE_NOT_YOUR_TURN');
        const before = a;
        a = await live(firstActor, roomId, { action: 'skip' }, a.turnId);
        check(a.activeUserId === firstObserver.userId && a.turnId !== before.turnId && a.lastResult.kind === 'skip' && a.lastResult.status === 'skipped', 'Pawrange explicit Skip hands durable turn to other participant without AI verdict');
        await updated(sub, guest, roomId, 'Pawrange handoff triggers real Realtime update');
        same(a, await live(guest, roomId), 'Pawrange guest restores handoff from hosted database');
        await denied(firstActor, roomId, { action: 'skip' }, before.turnId, 'DUEL_LIVE_STALE_TURN');
        a = await live(firstObserver, roomId, { action: 'skip' }, a.turnId);
        check(a.activeUserId === firstActor.userId && a.records.length === 2 && a.players.every(p => p.score === 0), 'Pawrange two reciprocal skips preserve zero unverified scores');
        same(a, await live(host, roomId), 'Pawrange reciprocal turn state matches on both clients');
      }
      game.passed = true;
    } catch (error) { game.failure = safeError(error); }
    finally {
      clearInterval(heartbeat); heartbeat = null;
      if (sub) await guest.client.removeChannel(sub.channel);
      if (roomId) await host.api.leave(roomId).catch(() => undefined);
      await persist();
      console.log(JSON.stringify({ event: 'game_smoke', gameId, passed: game.passed, failure: game.failure || null, providerBlocked: game.providerBlocked || null }));
    }
  }
  report.databaseAndProtocolPassed = report.games.length === 3 && report.games.every(game => game.passed);
  report.passed = report.databaseAndProtocolPassed && report.provider?.passed === true && !report.games.some(game => game.providerBlocked);
}

main().catch(error => { report.failure = safeError(error); }).finally(async () => {
  clearInterval(heartbeat);
  for (const ws of sockets) ws.terminate();
  for (const actor of actors) {
    await actor.client.removeAllChannels().catch(() => undefined);
    await actor.client.auth.signOut({ scope: 'global' }).catch(() => undefined);
    actor.client.realtime.disconnect(); actor.client.auth.stopAutoRefresh();
  }
  if (admin) {
    if (fixture.rooms.length) {
      const removed = await admin.from('duel_rooms').delete().in('id', fixture.rooms);
      report.cleanup.push({ kind: 'rooms', count: fixture.rooms.length, passed: !removed.error, code: removed.error?.code || null });
    }
    for (const user of fixture.users) {
      const removed = await admin.auth.admin.deleteUser(user.userId);
      report.cleanup.push({ kind: 'auth_user', userId: user.userId, passed: !removed.error, code: removed.error?.code || null });
    }
    for (const user of fixture.users) {
      const found = await admin.auth.admin.getUserById(user.userId);
      report.cleanup.push({ kind: 'auth_user_absent', userId: user.userId, passed: found.error?.status === 404 });
    }
    if (fixture.rooms.length) {
      const found = await admin.from('duel_rooms').select('id').in('id', fixture.rooms);
      report.cleanup.push({ kind: 'rooms_absent', passed: !found.error && found.data?.length === 0 });
    }
    admin.realtime.disconnect(); admin.auth.stopAutoRefresh();
  }
  fixture.cleaned = report.cleanup.length > 0 && report.cleanup.every(item => item.passed);
  report.finishedAt = new Date().toISOString();
  report.passed = report.passed && fixture.cleaned;
  await persist();
  console.log(JSON.stringify({ event: 'complete', projectRef, runId, passed: report.passed,
    checks: report.checks.length, cleaned: fixture.cleaned, failure: report.failure || null }));
  process.exitCode = report.passed ? 0 : 1;
});
