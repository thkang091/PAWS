// Local PostgreSQL protocol validation. No hosted connection or credentials.
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../..');
const {PGlite}=require(path.join(root,'.expo/duel-db-qa/node_modules/@electric-sql/pglite'));
const db=new PGlite();
const migration='supabase/migrations/20261114073746_duel_turn_development_flow.sql';
(async()=>{
 const original=await fs.readFile(path.join(root,'supabase/tests/duel_unscored_game_flows.cjs'),'utf8');
 await db.exec(/const bootstrap = `([\s\S]*?)`;/m.exec(original)[1]);
 for(const name of ['20261106223109_duel_same_place_rooms.sql','20261113100206_duel_unscored_game_flows.sql','20261114071017_duel_pause_rock_paper_woof.sql'])await db.exec(await fs.readFile(path.join(root,'supabase/migrations',name),'utf8'));
 const legacy=await fs.readFile(path.join(root,'supabase/tests/duel_paused_game_smoke.sql'),'utf8');
 const before=(await db.exec(legacy)).flatMap(r=>r.rows??[]).find(r=>r.duel_pause_smoke)?.duel_pause_smoke;
 if(!before?.passed)throw Error('Legacy before: '+JSON.stringify(before));
 const source=await fs.readFile(path.join(root,migration),'utf8');await db.exec(source);
 const report=(await db.exec(await fs.readFile(path.join(root,'supabase/tests/duel_turn_development_smoke.sql'),'utf8'))).flatMap(r=>r.rows??[]).find(r=>r.duel_turn_smoke)?.duel_turn_smoke;
 if(!report?.passed)throw Error(JSON.stringify(report));
 const after=(await db.exec(legacy)).flatMap(r=>r.rows??[]).find(r=>r.duel_pause_smoke)?.duel_pause_smoke;
 if(!after?.passed)throw Error('Legacy after: '+JSON.stringify(after));
 const cleanup=(await db.query('select (select count(*) from auth.users) as users,(select count(*) from private.duel_turn_matches) as matches')).rows[0];
 if(cleanup.users!==0||cleanup.matches!==0)throw Error('Rollback failed');
 const out=path.join(root,'docs/qa/duel-turns-2026-11-14');await fs.mkdir(out,{recursive:true});
 const complete={...report,migration,sha256:crypto.createHash('sha256').update(source).digest('hex'),legacyBefore:before.assertions,legacyAfter:after.assertions,cleanup,engine:'PGlite',hostedTested:false};
 await fs.writeFile(path.join(out,'sql-checks.json'),JSON.stringify(complete,null,2));console.log(JSON.stringify(complete));
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>db.close());
