/* Local PostgreSQL contract tests. No hosted connections or credentials.
 * Uses the existing isolated @electric-sql/pglite@0.5.15 QA installation.
 * Run: node supabase/tests/duel_unscored_game_flows.cjs
 */
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const root = path.resolve(__dirname, '../..');
const { PGlite } = require(path.join(root, '.expo/duel-db-qa/node_modules/@electric-sql/pglite'));
const migrationPath = path.join(root, 'supabase/migrations/20261113100206_duel_unscored_game_flows.sql');
const assertions = [];
const assert = (value, message) => { if (!value) throw Error(message); assertions.push(message); };
const bootstrap = `
create role anon nologin; create role authenticated nologin;
create schema auth; grant usage on schema auth,public to anon,authenticated;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid; $$;
grant execute on function auth.uid() to anon,authenticated;
create table public.profiles(id uuid primary key references auth.users(id));
create table public.dogs(id uuid primary key,owner_id uuid not null references public.profiles(id),name text not null,
gender text,age_years numeric,breed text,obedience_level text,energy_level text,dog_tag text unique);
`;
const users = Object.fromEntries(['host','guest','outsider'].map(name => [name,{user:crypto.randomUUID(),dog:crypto.randomUUID()}]));
const db = new PGlite();
let room, state;
const scalar = async (sql, values=[]) => (await db.query(sql,values)).rows[0]?.value;
async function as(label, sql, values=[], role='authenticated') {
  await db.exec(`savepoint request; set local role ${role};`);
  try {
    await db.query("select set_config('request.jwt.claim.sub',$1,true)",[label ? users[label].user : '']);
    const result = await scalar(sql,values);
    await db.exec('release savepoint request; reset role;');
    return result;
  } catch(error) { await db.exec('rollback to savepoint request; release savepoint request; reset role;'); throw error; }
}
async function rejects(run, code) {
  try { await run(); } catch(error) { assert(error.message.includes(code),`Expected ${code}, received ${error.message}`); return; }
  throw Error(`Expected rejection ${code}`);
}
async function rpc(label,name,values=[]) {
  return as(label,`select public.${name}(${values.map((_,i)=>'$'+(i+1)).join(',')}) as value`,values);
}
async function flow(label,action,payload={},id=state?.roundId) {
  return rpc(label,'duel_flow_action',[room,action,action==='get' ? null : id,JSON.stringify(payload)]);
}
async function createRoom() {
  const created=await rpc('host','create_duel_room',[users.host.dog,crypto.randomUUID()]);
  room=created.room.id;
  await rpc('guest','join_duel_room',[created.room.code,users.guest.dog]);
}
async function start(game) {
  await rpc('host','reset_duel_round',[room]);
  await rpc('host','set_duel_ready',[room,true]); await rpc('guest','set_duel_ready',[room,true]);
  await rejects(()=>rpc('guest','select_duel_game',[room,game]),'DUEL_HOST_REQUIRED');
  await rpc('host','select_duel_game',[room,game]);
  await rpc('host','start_duel_room',[room]);
  state=await flow('host','get');
  return state;
}
const player=(s,label)=>s.players.find(p=>p.userId===users[label].user);
async function setup() {
  if(state.gameId==='rock-paper-woof') {
    await rejects(()=>flow('host','ready',{ready:true}),'DUEL_FLOW_CHOICE_REQUIRED');
    state=await flow('host','choice',{choice:'sit'});
    const hidden=await flow('guest','get');
    assert(player(hidden,'host').choice===null && player(hidden,'host').choiceLocked,'Opponent choice hidden after lock');
    await rejects(()=>flow('host','choice',{choice:'stand'}),'DUEL_FLOW_CHOICE_LOCKED');
    const again=await flow('host','choice',{choice:'sit'});
    assert(again.revision===state.revision,'Identical choice retry is idempotent');
    state=await flow('guest','choice',{choice:'down'});
  }
  if(state.gameId==='pawrange' && state.config.objects.length===0) {
    await rejects(()=>flow('guest','ready',{ready:true}),'DUEL_FLOW_CONFIG_REQUIRED');
    for(const objects of [[],['one','two'],['one','','three'],['one','x'.repeat(61),'three'],['one',2,'three']]) {
      await rejects(()=>flow('host','configure',{objects}),'DUEL_FLOW_INVALID_REQUEST');
    }
    await rejects(()=>flow('guest','configure',{objects:['a','b','c']}),'DUEL_HOST_REQUIRED');
    state=await flow('host','configure',{objects:[' Soft ball ','Rope toy','Large plush']});
    assert(state.config.objects[0]==='Soft ball','Object names trimmed and preserved in server config');
  }
  if(state.gameId==='just-right') {
    await rejects(()=>flow('guest','configure',{stance:'down'}),'DUEL_HOST_REQUIRED');
    await rejects(()=>flow('host','configure',{stance:'stand'}),'DUEL_FLOW_INVALID_REQUEST');
    state=await flow('host','configure',{stance:'down'});
  }
  await flow('host','ready',{ready:true});
  if(state.gameId==='just-right') await rejects(()=>flow('host','configure',{stance:'sit'}),'DUEL_FLOW_CONFIG_LOCKED');
  state=await flow('guest','ready',{ready:true});
  assert(state.phase==='countdown','Both Ready schedule a shared countdown');
  assert(Date.parse(state.endsAt)-Date.parse(state.startsAt)===20_000,'Server round duration is exactly 20 seconds');
  assert(Date.parse(state.startsAt)-Date.parse(state.serverTime)>6500,'Countdown leaves time for recording acknowledgments');
}
async function shiftRound(secondsAgo) {
  // Only the local test administrator moves synthetic timestamps. The deployed
  // RPC never accepts timestamps or a clock override from a client.
  await db.query("update private.duel_flow_rounds set starts_at=clock_timestamp()-($2::text||' seconds')::interval,ends_at=clock_timestamp()-($2::text||' seconds')::interval+interval '20 seconds' where id=$1",[state.roundId,secondsAgo]);
}
async function recordAndSubmit(previousRecordingId) {
  await flow('host','capturing'); await flow('guest','capturing');
  await shiftRound(1); state=await flow('host','get');
  assert(state.phase==='recording','Both pre-start acknowledgments permit recording');
  await rejects(()=>flow('host','submit',{recordingId:crypto.randomUUID(),durationSeconds:20}),'DUEL_FLOW_INVALID_PHASE');
  await shiftRound(21); state=await flow('host','get');
  assert(state.phase==='review','Server end deadline exposes review');
  await rejects(()=>flow('host','submit',{recordingId:crypto.randomUUID(),durationSeconds:19}),'DUEL_FLOW_INCOMPLETE_RECORDING');
  await rejects(()=>flow('host','submit',{recordingId:crypto.randomUUID(),durationSeconds:20,score:1}),'DUEL_FLOW_INVALID_REQUEST');
  if(previousRecordingId) await rejects(()=>flow('host','submit',{recordingId:previousRecordingId,durationSeconds:20}),'DUEL_FLOW_RECORDING_USED');
  const recordingId=crypto.randomUUID();
  state=await flow('host','submit',{recordingId,durationSeconds:20});
  assert(state.phase==='review' && player(state,'host').submitted && !player(state,'guest').submitted,'First completion waits for the peer');
  if(state.gameId==='rock-paper-woof') assert(player(await flow('guest','get'),'host').choice===null,'Choice remains hidden until both recordings complete');
  const repeated=await flow('host','submit',{recordingId,durationSeconds:20});
  assert(repeated.revision===state.revision,'Exact metadata retry does not duplicate submission');
  await rejects(()=>flow('host','submit',{recordingId:crypto.randomUUID(),durationSeconds:20}),'DUEL_FLOW_ALREADY_SUBMITTED');
  state=await flow('guest','submit',{recordingId:crypto.randomUUID(),durationSeconds:20.2});
  assert(state.phase==='round_complete' && state.verification==='disabled' && state.score===null && state.winnerUserId===null,'Both submissions complete only an unscored round');
  if(state.gameId==='rock-paper-woof') assert(player(state,'host').choice==='sit' && player(state,'guest').choice==='down','Locked choices revealed together at completion');
  return recordingId;
}

(async()=>{
  const report={kind:'Isolated actual PostgreSQL flow authorization and transition tests',executedAt:new Date().toISOString(),
    limitations:['Single-connection PGlite does not prove concurrent multi-process lock scheduling.','No hosted DB, Realtime delivery, camera, media upload, or AI was exercised.','Synthetic timestamps are advanced by the test administrator only.']};
  try {
    await db.exec(bootstrap);
    const base=await fs.readFile(path.join(root,'supabase/migrations/20261106223109_duel_same_place_rooms.sql'),'utf8');
    const legacyTests=await fs.readFile(path.join(root,'supabase/tests/duel_same_place_rooms.sql'),'utf8');
    await db.exec(base);
    report.legacyBefore=(await db.exec(legacyTests)).flatMap(r=>r.rows).find(r=>r.passed_assertions!==undefined)?.passed_assertions;
    const migration=await fs.readFile(migrationPath,'utf8');
    report.migration={path:path.relative(root,migrationPath),sha256:crypto.createHash('sha256').update(migration).digest('hex')};
    await db.exec(migration);
    report.deployment=(await db.exec(await fs.readFile(path.join(__dirname,'duel_unscored_deployment_checks.sql'),'utf8'))).flatMap(r=>r.rows)[0].duel_flow_deployment;
    report.legacyAfter=(await db.exec(legacyTests)).flatMap(r=>r.rows).find(r=>r.passed_assertions!==undefined)?.passed_assertions;
    assert(report.legacyAfter===report.legacyBefore && report.legacyAfter>0,'Existing room assertions pass unchanged after upgrade');
    await db.exec('begin');
    for(const [label,u] of Object.entries(users)) {
      await db.query('insert into auth.users values($1)',[u.user]);
      await db.query('insert into public.profiles values($1)',[u.user]);
      await db.query('insert into public.dogs(id,owner_id,name) values($1,$2,$3)',[u.dog,u.user,`Flow ${label}`]);
    }
    assert(await scalar("select not has_function_privilege('anon','public.duel_flow_action(uuid,text,uuid,jsonb)','EXECUTE') as value"),'Unauthenticated role cannot execute flow RPC');
    assert(await scalar("select bool_and(relrowsecurity) as value from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='private' and relname in ('duel_flow_matches','duel_flow_rounds','duel_flow_players')"),'All private flow tables enable RLS');
    await createRoom();
    await rejects(()=>rpc(null,'duel_flow_action',[room,'get',null,'{}']),'DUEL_AUTH_REQUIRED');
    await rejects(()=>flow('outsider','get'),'DUEL_ROOM_NOT_FOUND');
    await rejects(()=>as('host','select count(*) as value from private.duel_flow_players'),'permission denied');
    await rejects(()=>as('host','select private.duel_flow_snapshot($1) as value',[room]),'permission denied');
    await rejects(()=>flow('host','get'),'DUEL_FLOW_NOT_FOUND');
    let oldRound=null;
    for(const game of ['rock-paper-woof','one-more','just-right','pawrange']) {
      await start(game);
      const match=state.matchId;
      assert(state.gameId===game && state.phase==='preparing' && state.players.length===2,'Starting creates the selected two-player flow');
      assert((await flow('host','get')).matchId===match && (await flow('host','get')).roundId===state.roundId,'Reload/Get resumes the same match and round');
      await rejects(()=>flow('host','ready',{ready:true},null),'DUEL_FLOW_STALE_ROUND');
      if(oldRound) await rejects(()=>flow('host','interrupt',{},oldRound),'DUEL_FLOW_STALE_ROUND');
      let previousSequence=[], previousRecording=null;
      for(let n=1;n<=state.roundCount;n++) {
        const expectedRound=state.roundId;
        assert(state.roundNumber===n && state.matchId===match,'Round progression retains match identity');
        if(game==='one-more') {
          assert(state.config.sequence.length===n && previousSequence.every((p,i)=>state.config.sequence[i]===p),'One More appends exactly one shared pose');
          assert(state.config.sequence.every((p,i,a)=>i===0 || p!==a[i-1]),'One More never repeats adjacent poses');
          previousSequence=[...state.config.sequence];
        }
        if(game==='just-right') assert(state.config.targetSeconds===[3,5,7][n-1],'Just Right uses shared 3/5/7-second targets');
        if(game==='pawrange' && n>1) assert(state.config.objects.join('|')==='Soft ball|Rope toy|Large plush','Object configuration persists across stages');
        await setup();
        if(game==='rock-paper-woof' && n===1) {
          await flow('host','capturing'); await shiftRound(1);
          state=await flow('host','get');
          assert(state.phase==='interrupted','Missing peer recording ACK interrupts rather than fabricating a round');
          state=await flow('host','retry');
          assert(state.roundId===expectedRound && state.phase==='interrupted','One-sided retry cannot restart');
          state=await flow('guest','retry');
          assert(state.roundId!==expectedRound && state.roundNumber===1 && state.phase==='preparing' && state.players.every(p=>!p.choiceLocked&&!p.cameraReady&&!p.capturing&&!p.submitted&&!p.continued),'Mutual retry creates a clean attempt at the same round number');
          await rejects(()=>flow('host','capturing',{},expectedRound),'DUEL_FLOW_STALE_ROUND');
          await setup();
        }
        previousRecording=await recordAndSubmit(previousRecording);
        const completed=state.roundId;
        state=await flow('host','continue');
        assert(state.phase==='round_complete' && state.roundId===completed,'One continuation cannot advance the peer');
        state=await flow('guest','continue');
        if(n<state.roundCount) {
          assert(state.phase==='preparing' && state.roundId!==completed && state.players.every(p=>!p.submitted&&!p.cameraReady&&!p.continued),'Both continuations create a fresh next round');
          await rejects(()=>flow('host','interrupt',{},completed),'DUEL_FLOW_STALE_ROUND');
        } else assert(state.phase==='complete' && state.roundId===completed && state.score===null && state.winnerUserId===null,'Final completion retains current round with no winner or score');
      }
      oldRound=state.roundId;
      assert((await flow('host','get')).phase==='complete','Get does not silently restart a completed match');
    }
    await start('one-more'); const originalRound=state.roundId;
    state=await flow('guest','interrupt'); assert(state.phase==='interrupted','Either participant can interrupt an active flow');
    await flow('host','retry'); state=await flow('guest','retry');
    assert(state.roundId!==originalRound && state.config.sequence.length===1,'Mutual retry preserves sequence length');
    await rpc('host','reset_duel_round',[room]); state=await flow('host','get');
    assert(state.phase==='interrupted','Existing room reset interrupts the active flow');
    await rejects(()=>flow('host','retry'),'DUEL_FLOW_INACTIVE');
    await start('one-more');
    await rpc('guest','leave_duel_room',[room]); state=await flow('host','get');
    assert(state.phase==='interrupted','Member departure interrupts the active flow');
    await rejects(()=>flow('guest','get'),'DUEL_ROOM_NOT_FOUND');
    const roomData=await rpc('host','get_duel_room',[room]);
    await rpc('outsider','join_duel_room',[roomData.room.code,users.outsider.dog]);
    await rejects(()=>flow('outsider','get'),'DUEL_FLOW_NOT_FOUND');
    await rpc('host','leave_duel_room',[room]);
    assert((await flow('host','get')).phase==='interrupted','Host closure cannot revive an interrupted match');
    await db.query('delete from public.duel_rooms where id=$1',[room]);
    assert(await scalar('select count(*)=0 as value from private.duel_flow_matches'),'Room deletion safely cascades through match, rounds, and submissions');
    await createRoom(); await start('just-right');
    await db.query("update public.duel_rooms set expires_at=clock_timestamp()-interval '1 second' where id=$1",[room]);
    state=await flow('host','get');
    assert(state.phase==='interrupted','Expired room interrupts the flow on refresh');
    await rejects(()=>flow('host','retry'),'DUEL_FLOW_INACTIVE');
    await rpc('host','leave_duel_room',[room]);
    await createRoom(); await start('one-more');
    await db.query('update public.dogs set owner_id=$2 where id=$1',[users.guest.dog,users.outsider.user]);
    state=await flow('host','get');
    assert(state.phase==='interrupted','Dog ownership changes invalidate the capture identity');
    await db.exec('rollback');
    assert(await scalar('select count(*)=0 as value from private.duel_flow_matches'),'All synthetic flow records rolled back');
    report.passed=true;
  }catch(error){ report.passed=false; report.error={message:error.message,code:error.code,detail:error.detail,where:error.where}; await db.exec('rollback').catch(()=>{}); process.exitCode=1; }
  finally {
    report.passedAssertions=assertions.length; report.assertions=assertions;
    await db.close();
    const out=path.join(root,'docs/qa/duel-unscored-flows-2026-11-13'); await fs.mkdir(out,{recursive:true});
    await fs.writeFile(path.join(out,'sql-pglite-verification.json'),JSON.stringify(report,null,2));
    console.log(JSON.stringify({...report,assertions:undefined},null,2));
  }
})().catch(error=>{console.error(error);process.exitCode=1});
