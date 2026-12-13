import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const argv = process.argv.slice(2);
const manifestPath = resolve(root, argv[0] ?? 'scripts/hold-validation/mat-tracking/manifest.json');
const output = resolve(root, argv[1] ?? 'artifacts/hold-validation/mat-tracking');
const trackerFlag = argv.indexOf('--tracker');
const tracker = resolve(root, trackerFlag >= 0 ? argv[trackerFlag + 1] : 'node_modules/expo-camera/ios/Current/PawsTargetTracker.swift');
const iosSourceFlag = argv.indexOf('--ios-typecheck-source');
const iosSource = iosSourceFlag >= 0 ? resolve(root, argv[iosSourceFlag + 1]) : null;
const harness = join(root, 'scripts/hold-validation/mat-tracking/main.swift');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const inside = p => { const r = relative(root, p); return r !== '..' && !r.startsWith(`..${sep}`) && !isAbsolute(r); };
const quad = points => {
  if (!Array.isArray(points) || points.length !== 4 || points.some(p => !Number.isFinite(p?.x) || !Number.isFinite(p?.y) || p.x<0 || p.x>1 || p.y<0 || p.y>1)) return false;
  const turns=points.map((a,i)=>{const b=points[(i+1)%4],c=points[(i+2)%4];return (b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);});
  return turns.every(v=>v>1e-6) || turns.every(v=>v< -1e-6);
};
try {
  if (![manifestPath, output, tracker, harness, ...(iosSource ? [iosSource] : [])].every(inside)) throw new Error('All paths must remain inside this project.');
  const manifest=JSON.parse(readFileSync(manifestPath,'utf8'));
  if(manifest.version!==1 || manifest.captureProtocol!=='mat-handheld-front-v1' || !manifest.cases?.length) throw new Error('No admitted real mat videos. No native execution is allowed.');
  const ids=new Set();
  const cases=manifest.cases.map(item=>{
    if(!/^[a-z0-9][a-z0-9-]{0,79}$/.test(item.id) || ids.has(item.id)) throw new Error('Invalid or repeated case ID.');
    ids.add(item.id);
    if(item.dataKind!=='real-video' || item.capture?.reviewedBeforeInference!==true || item.capture?.cameraHandling!=='handheld_observed' || !['frontal','front_oblique'].includes(item.capture?.view) || item.retired===true) throw new Error(`Capture review missing: ${item.id}`);
    const video=realpathSync(resolve(dirname(manifestPath),item.videoPath));
    if(!inside(video) || sha(readFileSync(video))!==item.sha256) throw new Error(`Input provenance mismatch: ${item.id}`);
    if(!quad(item.seed?.corners) || !Number.isFinite(item.seed?.timestampMs) || item.seed.timestampMs<0 || item.groundTruth?.independentOfTracker!==true || !item.groundTruth?.frames?.length) throw new Error(`Independent annotation missing: ${item.id}`);
    if(!Number.isFinite(item.targetFps??10) || (item.targetFps??10)<2 || (item.targetFps??10)>15) throw new Error(`Invalid replay FPS: ${item.id}`);
    for(const frame of item.groundTruth.frames) if(!Number.isFinite(frame.timestampMs) || !['visible','partial','unobservable'].includes(frame.visibility) || (frame.visibility==='visible' && !quad(frame.corners))) throw new Error(`Malformed annotation: ${item.id}`);
    return { ...item, video };
  });
  const sourceHash=sha(readFileSync(tracker));
  if(argv.includes('--validate-only')) { console.log(JSON.stringify({status:'inputs_validated',caseCount:cases.length,trackerSha256:sourceHash,iosTypecheckSourceSha256:iosSource?sha(readFileSync(iosSource)):null,inferenceExecuted:false})); process.exit(0); }
  if(process.platform!=='darwin') throw new Error('Apple Vision needs macOS. No inference was run.');
  if(existsSync(output) && readdirSync(output).length) throw new Error('Use a fresh artifact directory.');
  mkdirSync(output,{recursive:true});
  const binary=join(output,'mat-tracker-replay');
  const arch=process.arch==='arm64'?'arm64':process.arch==='x64'?'x86_64':null;
  if(!arch) throw new Error('Unsupported macOS architecture.');
  const compile=spawnSync('xcrun',['--sdk','macosx','swiftc','-swift-version','5','-O','-target',`${arch}-apple-macos14.0`,'-framework','AVFoundation','-framework','CoreImage','-framework','CoreVideo','-framework','ImageIO','-framework','Vision',tracker,harness,'-o',binary],{encoding:'utf8',timeout:120000});
  writeFileSync(join(output,'compiler.txt'),`${compile.stdout??''}${compile.stderr??''}`);
  const report={version:1,kind:'production-mat-tracker-native-replay',startedAt:new Date().toISOString(),compileStatus:compile.status===0?'passed':'failed',trackerSource:relative(root,tracker).split(sep).join('/'),trackerSha256:sourceHash,harnessSha256:sha(readFileSync(harness)),manifestSha256:sha(readFileSync(manifestPath)),actualCamera:false,accuracyMeasured:false,cases:[]};
  if(iosSource) {
    const sdk=spawnSync('xcrun',['--sdk','iphoneos','--show-sdk-path'],{encoding:'utf8',timeout:15000});
    const check=sdk.status===0 ? spawnSync('xcrun',['--sdk','iphoneos','swiftc','-swift-version','5','-typecheck','-target','arm64-apple-ios16.4','-sdk',sdk.stdout.trim(),tracker,iosSource],{encoding:'utf8',timeout:120000}) : sdk;
    writeFileSync(join(output,'ios-typecheck.txt'),`${check.stdout??''}${check.stderr??''}`);
    report.iosTypecheck={target:'arm64-apple-ios16.4',status:check.status===0&&!check.error?'passed':'failed',source:relative(root,iosSource).split(sep).join('/'),sourceSha256:sha(readFileSync(iosSource)),processExitCode:check.status};
  }
  writeFileSync(join(output,'native-run.json'),JSON.stringify(report,null,2));
  if(compile.status!==0 || compile.error) throw new Error('Production tracker did not compile. Inspect compiler.txt.');
  if(report.iosTypecheck?.status==='failed') throw new Error('Production iOS tracker pair did not typecheck. Inspect ios-typecheck.txt.');
  for(const item of cases) {
    const seedPath=join(output,`${item.id}.seed.json`), resultPath=join(output,`${item.id}.analysis.json`);
    writeFileSync(seedPath,JSON.stringify({id:item.id,seed:item.seed}));
    const run=spawnSync(binary,[item.video,seedPath,resultPath,String(item.targetFps??10)],{encoding:'utf8',timeout:180000,maxBuffer:1024*1024});
    writeFileSync(join(output,`${item.id}.stderr.txt`),run.stderr??'');
    let okay=run.status===0 && !run.error && existsSync(resultPath);
    if(okay) { const v=JSON.parse(readFileSync(resultPath,'utf8')); okay=v.kind==='production-mat-tracker-replay' && v.frames?.length>1; }
    report.cases.push({id:item.id,status:okay?'replayed':'error',videoSha256:item.sha256,analysisFile:okay?relative(output,resultPath):null,processExitCode:run.status,processTimedOut:run.error?.code==='ETIMEDOUT'});
    writeFileSync(join(output,'native-run.json'),JSON.stringify(report,null,2));
    console.log(JSON.stringify(report.cases.at(-1)));
  }
  report.completedAt=new Date().toISOString();
  report.errorCount=report.cases.filter(c=>c.status!=='replayed').length;
  writeFileSync(join(output,'native-run.json'),JSON.stringify(report,null,2));
  if(report.errorCount) process.exitCode=1;
} catch(error) { console.error(JSON.stringify({status:'error',message:error.message}));process.exitCode=1; }
