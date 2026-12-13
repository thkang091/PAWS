import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync,mkdirSync,readFileSync,readdirSync,writeFileSync } from 'node:fs';
import { dirname,isAbsolute,join,relative,resolve,sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'../../..');
const argv=process.argv.slice(2);
const manifestPath=resolve(root,argv[0]??'scripts/hold-validation/mat-tracking/manifest-expanded-v3.json');
const output=resolve(root,argv[1]??'artifacts/hold-validation/mat-tracking/auto');
const flag=argv.indexOf('--tracker');
const tracker=resolve(root,flag>=0?argv[flag+1]:'node_modules/expo-camera/ios/Current/PawsTargetTracker.swift');
const baselineFlag=argv.indexOf('--baseline-source');
const baselineSource=resolve(root,baselineFlag>=0?argv[baselineFlag+1]:'modules/paws-pose/ios/TargetRectangleDetector.swift');
const harness=join(root,'scripts/hold-validation/mat-tracking/auto-main.swift');
const querySetFlag=argv.indexOf('--query-set');
const querySetPath=querySetFlag>=0?resolve(root,argv[querySetFlag+1]):null;
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const inside=p=>{const r=relative(root,p);return r!=='..'&&!r.startsWith(`..${sep}`)&&!isAbsolute(r);};
try {
  if(![manifestPath,output,tracker,baselineSource,harness,...(querySetPath?[querySetPath]:[])].every(inside))throw new Error('Paths must stay in project.');
  const validation=spawnSync(process.execPath,['scripts/hold-validation/mat-tracking/run.mjs',manifestPath,output,'--tracker',tracker,'--validate-only'],{cwd:root,encoding:'utf8'});
  if(validation.status!==0)throw new Error(validation.stderr||'Invalid input manifest');
  const manifest=JSON.parse(readFileSync(manifestPath,'utf8'));
  let cases=manifest.cases.map(item=>({...item,queries:item.groundTruth.frames.filter(f=>f.visibility==='visible'&&f.timestampMs>=200).map(f=>({
    id:`${item.id}-${f.timestampMs}`,timestampMs:f.timestampMs,
    tap:{x:f.corners.reduce((n,p)=>n+p.x,0)/4,y:f.corners.reduce((n,p)=>n+p.y,0)/4}
  }))}));
  let queryMode='positive-centroid-taps';
  if(querySetPath){
    const querySet=JSON.parse(readFileSync(querySetPath,'utf8'));
    const negative=querySet.kind==='frozen-real-frame-negative-mat-taps'&&querySet.reviewedBeforeContourAutoOutput===true;
    const delayed=querySet.kind==='frozen-real-frame-delayed-mat-taps'&&querySet.reviewedBeforeLeanAutoOutput===true;
    if(querySet.version!==1||(!negative&&!delayed))throw new Error('Invalid frozen query set.');
    queryMode=negative?'negative-taps':'delayed-taps';
    const ids=new Set();
    cases=querySet.cases.map(group=>{
      const item=manifest.cases.find(c=>c.id===group.id);
      if(!item||item.sha256!==group.videoSha256||!group.queries?.length)throw new Error('Negative query source mismatch.');
      for(const q of group.queries){
        if(!/^[a-z0-9-]+$/.test(q.id)||ids.has(q.id)||(negative&&q.expectedSelection!=='none')||(delayed&&(!Number.isFinite(q.delayMs)||q.delayMs<=0||q.delayMs>500))||!Number.isFinite(q.timestampMs)||q.timestampMs<200||!['x','y'].every(k=>Number.isFinite(q.tap?.[k])&&q.tap[k]>=0&&q.tap[k]<=1))throw new Error('Invalid explicit query.');
        ids.add(q.id);
      }
      return {...item,queries:group.queries.map(({id,timestampMs,tap,delayMs})=>({id,timestampMs,tap,...(delayed?{delayMs}:{})}))};
    });
  }
  if(argv.includes('--validate-only')){console.log(JSON.stringify({status:'inputs_validated',caseCount:cases.length,queryCount:cases.reduce((n,c)=>n+c.queries.length,0),inferenceExecuted:false}));process.exit(0);}
  if(process.platform!=='darwin')throw new Error('Apple Vision execution requires macOS.');
  if(existsSync(output)&&readdirSync(output).length)throw new Error('Use a fresh output directory.');
  mkdirSync(output,{recursive:true});
  const binary=join(output,'mat-auto-replay');
  const arch=process.arch==='arm64'?'arm64':process.arch==='x64'?'x86_64':null;
  if(!arch)throw new Error('Unsupported macOS architecture.');
  const compile=spawnSync('xcrun',['--sdk','macosx','swiftc','-swift-version','5','-O','-target',`${arch}-apple-macos14.0`,'-framework','AVFoundation','-framework','CoreImage','-framework','CoreVideo','-framework','ImageIO','-framework','Vision',tracker,harness,'-o',binary],{encoding:'utf8',timeout:120000});
  writeFileSync(join(output,'compiler.txt'),`${compile.stdout??''}${compile.stderr??''}`);
  const report={version:1,kind:'production-live-mat-scan-native-replay',startedAt:new Date().toISOString(),compileStatus:compile.status===0?'passed':'failed',trackerSha256:sha(readFileSync(tracker)),harnessSha256:sha(readFileSync(harness)),baselineSourceSha256:sha(readFileSync(baselineSource)),manifestSha256:sha(readFileSync(manifestPath)),querySetSha256:querySetPath?sha(readFileSync(querySetPath)):null,queryMode,actualCamera:false,annotationAssistedTaps:true,cases:[]};
  writeFileSync(join(output,'native-run.json'),JSON.stringify(report,null,2));
  if(compile.status!==0||compile.error)throw new Error('Auto harness/core compile failed. Inspect compiler.txt.');
  for(const item of cases){
    const queries=join(output,`${item.id}.queries.json`),analysis=join(output,`${item.id}.auto.json`);
    writeFileSync(queries,JSON.stringify(item.queries,null,2));
    const video=resolve(dirname(manifestPath),item.videoPath);
    const run=spawnSync(binary,[video,queries,analysis],{encoding:'utf8',timeout:180000,maxBuffer:1024*1024});
    writeFileSync(join(output,`${item.id}.stderr.txt`),run.stderr??'');
    let okay=run.status===0&&!run.error&&existsSync(analysis);
    if(okay){const data=JSON.parse(readFileSync(analysis,'utf8'));okay=data.kind==='production-live-mat-scan-replay'&&data.queries?.length===item.queries.length;}
    report.cases.push({id:item.id,status:okay?'scanned':'error',queryCount:item.queries.length,videoSha256:item.sha256,analysisFile:okay?relative(output,analysis):null,processExitCode:run.status});
    writeFileSync(join(output,'native-run.json'),JSON.stringify(report,null,2));
    console.log(JSON.stringify(report.cases.at(-1)));
  }
  report.completedAt=new Date().toISOString();report.errorCount=report.cases.filter(c=>c.status!=='scanned').length;
  writeFileSync(join(output,'native-run.json'),JSON.stringify(report,null,2));
  if(report.errorCount)process.exitCode=1;
}catch(error){console.error(JSON.stringify({status:'error',message:error.message}));process.exitCode=1;}
