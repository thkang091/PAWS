// Local PGlite validation; never connects to hosted Supabase.
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../..');
const {PGlite}=require(path.join(root,'.expo/duel-db-qa/node_modules/@electric-sql/pglite'));
const migration='supabase/migrations/20261114071017_duel_pause_rock_paper_woof.sql';
const db=new PGlite();
(async()=>{
 const prior=await fs.readFile(path.join(root,'supabase/tests/duel_unscored_game_flows.cjs'),'utf8');
 const bootstrap=/const bootstrap = `([\s\S]*?)`;/m.exec(prior)[1];
 await db.exec(bootstrap);
 for(const name of ['20261106223109_duel_same_place_rooms.sql','20261113100206_duel_unscored_game_flows.sql'])await db.exec(await fs.readFile(path.join(root,'supabase/migrations',name),'utf8'));
 const source=await fs.readFile(path.join(root,migration),'utf8');
 await db.exec(source);
 const results=await db.exec(await fs.readFile(path.join(root,'supabase/tests/duel_paused_game_smoke.sql'),'utf8'));
 const report=results.flatMap(r=>r.rows??[]).find(r=>r.duel_pause_smoke)?.duel_pause_smoke;
 if(!report?.passed)throw Error(JSON.stringify(report));
 const cleanup=(await db.query('select (select count(*) from auth.users) as users,(select count(*) from private.duel_flow_matches) as matches')).rows[0];
 if(cleanup.users!==0||cleanup.matches!==0)throw Error('Rollback failed');
 const out=path.join(root,'docs/qa/duel-pause-2026-11-14');await fs.mkdir(out,{recursive:true});
 const complete={...report,migration,sha256:crypto.createHash('sha256').update(source).digest('hex'),cleanup,engine:'PGlite',hostedTested:false};
 await fs.writeFile(path.join(out,'sql-checks.json'),JSON.stringify(complete,null,2));
 console.log(JSON.stringify(complete));
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>db.close());
