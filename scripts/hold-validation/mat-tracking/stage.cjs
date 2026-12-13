// Build an isolated audited upload bundle. This script never submits an EAS job.
const fs=require('node:fs'), path=require('node:path'), crypto=require('node:crypto'), cp=require('node:child_process');
const root=path.resolve(__dirname,'../../..'), label=process.argv[2];
const includeAuto=process.argv.includes('--auto');
const negativeFlag=process.argv.indexOf('--negative-taps');
const negativePath=negativeFlag>=0?path.resolve(root,process.argv[negativeFlag+1]):null;
const delayedFlag=process.argv.indexOf('--delayed-taps');
const delayedPath=delayedFlag>=0?path.resolve(root,process.argv[delayedFlag+1]):null;
if(negativePath&&(!includeAuto||path.dirname(negativePath)!==path.join(root,'scripts','hold-validation','mat-tracking')))throw new Error('Negative taps require Auto and a local validation query file.');
if(delayedPath&&(!includeAuto||path.dirname(delayedPath)!==path.join(root,'scripts','hold-validation','mat-tracking')))throw new Error('Delayed taps require Auto and a local validation query file.');
if(!label || !/^[a-z0-9-]+$/.test(label)) throw new Error('Supply a fresh simple stage label.');
const stage=path.join(root,'.expo',`mat-validation-${label}-cloud`);
const manifestPath='scripts/hold-validation/mat-tracking/manifest.json';
const sourceManifestPath=path.resolve(root,process.argv[3]||manifestPath);
if(path.dirname(sourceManifestPath)!==path.join(root,'scripts','hold-validation','mat-tracking'))throw new Error('Use a manifest in the mat-tracking validation directory.');
const valid=cp.spawnSync(process.execPath,['scripts/hold-validation/mat-tracking/run.mjs',sourceManifestPath,'artifacts/hold-validation/mat-tracking','--validate-only'],{cwd:root,encoding:'utf8'});
if(valid.status!==0) throw new Error(valid.stderr || 'Probe inputs failed validation.');
const manifest=JSON.parse(fs.readFileSync(sourceManifestPath,'utf8'));
const sha=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const files=new Map();
const add=(name,data)=>{if(files.has(name)||name.startsWith('/')||name.split('/').includes('..'))throw new Error('Unsafe stage path');files.set(name,Buffer.isBuffer(data)?data:Buffer.from(data));};
for(const item of manifest.cases){
  const video=fs.realpathSync(path.resolve(path.dirname(sourceManifestPath),item.videoPath));
  const mediaRoot=path.join(root,'.hold-validation-media','mat-handheld-v1')+path.sep;
  if(!video.startsWith(mediaRoot))throw new Error('Only newly admitted mat media may be staged.');
  const bytes=fs.readFileSync(video);if(sha(bytes)!==item.sha256)throw new Error('Media changed');
  const relative=path.relative(root,video).split(path.sep).join('/');if(!files.has(relative))add(relative,bytes);
}
add(manifestPath,fs.readFileSync(sourceManifestPath));
for(const name of ['scripts/hold-validation/mat-tracking/run.mjs','scripts/hold-validation/mat-tracking/main.swift'])add(name,fs.readFileSync(path.join(root,name)));
if(includeAuto){
  for(const name of ['scripts/hold-validation/mat-tracking/run-auto.mjs','scripts/hold-validation/mat-tracking/auto-main.swift'])add(name,fs.readFileSync(path.join(root,name)));
  add('native/TargetRectangleDetector.swift',fs.readFileSync(path.join(root,'modules/paws-pose/ios/TargetRectangleDetector.swift')));
  if(negativePath){
    const checked=cp.spawnSync(process.execPath,['scripts/hold-validation/mat-tracking/run-auto.mjs',sourceManifestPath,'artifacts/hold-validation/mat-tracking/auto-negative','--query-set',negativePath,'--validate-only'],{cwd:root,encoding:'utf8'});
    if(checked.status!==0)throw new Error(checked.stderr||'Negative query inputs invalid.');
    add('scripts/hold-validation/mat-tracking/negative-taps.json',fs.readFileSync(negativePath));
  }
  if(delayedPath){
    const checked=cp.spawnSync(process.execPath,['scripts/hold-validation/mat-tracking/run-auto.mjs',sourceManifestPath,'artifacts/hold-validation/mat-tracking/auto-delayed','--query-set',delayedPath,'--validate-only'],{cwd:root,encoding:'utf8'});
    if(checked.status!==0)throw new Error(checked.stderr||'Delayed query inputs invalid.');
    add('scripts/hold-validation/mat-tracking/delayed-taps.json',fs.readFileSync(delayedPath));
  }
}
const trackerSource='node_modules/expo-camera/ios/Current/PawsTargetTracker.swift';
add('native/PawsTargetTracker.swift',fs.readFileSync(path.join(root,trackerSource)));
const cameraSource='node_modules/expo-camera/ios/Current/PawsObjectTracker.swift';
add('native/PawsObjectTracker.swift',fs.readFileSync(path.join(root,cameraSource)));
const app=JSON.parse(fs.readFileSync(path.join(root,'app.json'),'utf8')).expo;
add('app.json',JSON.stringify({expo:{name:'PAWS Private Mat Tracking Validation',slug:'paws',owner:app.owner,version:app.version,ios:{bundleIdentifier:app.ios.bundleIdentifier},extra:{eas:{projectId:app.extra.eas.projectId}}}},null,2));
add('package.json',JSON.stringify({name:'paws-private-mat-validation',version:'1.0.0',private:true,dependencies:{expo:'~56.0.22'}},null,2));
add('eas.json',JSON.stringify({cli:{appVersionSource:'local'},build:{'mat-native-validation':{withoutCredentials:true,distribution:'internal',environment:'development',ios:{config:'mat-native-validation.yml',image:'macos-tahoe-26.4-xcode-26.4'},env:{EXPO_NO_DOTENV:'1'}}}},null,2));
const autoCommand=includeAuto?'    - run:\n        name: Compare live Auto on exact annotated frames against old rectangle heuristic\n        command: node scripts/hold-validation/mat-tracking/run-auto.mjs scripts/hold-validation/mat-tracking/manifest.json artifacts/hold-validation/mat-tracking/auto --tracker native/PawsTargetTracker.swift --baseline-source native/TargetRectangleDetector.swift\n':'';
add('.eas/build/mat-native-validation.yml',`build:\n  name: Mat tracking on real handheld video\n  steps:\n    - eas/checkout\n    - run:\n        name: Typecheck iOS16.4 camera pair and replay production tracker on macOS\n        command: node scripts/hold-validation/mat-tracking/run.mjs scripts/hold-validation/mat-tracking/manifest.json artifacts/hold-validation/mat-tracking --tracker native/PawsTargetTracker.swift --ios-typecheck-source native/PawsObjectTracker.swift\n${autoCommand}    - eas/upload_artifact:\n        name: Upload actual native observations and provenance\n        if: \${ always() }\n        inputs:\n          type: build-artifact\n          path: artifacts/hold-validation/mat-tracking\n`);
add('.easignore','node_modules/\n.env*\n.expo/\nartifacts/\n*.log\n*.pem\n*.key\n*.p12\n');
if(fs.existsSync(stage)&&fs.readdirSync(stage).length)throw new Error('Use a new stage label; stages are immutable.');
for(const [name,bytes] of files){const dest=path.join(stage,name);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.writeFileSync(dest,bytes,{flag:'wx'});}
const audit={version:1,createdAt:new Date().toISOString(),stage:path.relative(root,stage).split(path.sep).join('/'),submitted:false,noAppDeployment:true,includeAuto,trackerSource,trackerSha256:sha(files.get('native/PawsTargetTracker.swift')),cameraSource,cameraSourceSha256:sha(files.get('native/PawsObjectTracker.swift')),baselineSourceSha256:includeAuto?sha(files.get('native/TargetRectangleDetector.swift')):null,sourceManifestPath:path.relative(root,sourceManifestPath).split(path.sep).join('/'),manifestSha256:sha(files.get(manifestPath)),caseCount:manifest.cases.length,independentSources:new Set(manifest.cases.map(item=>item.sourceGroup)).size,files:[...files].map(([name,bytes])=>({path:name,bytes:bytes.length,sha256:sha(bytes)}))};
audit.negativeQuerySetSha256=negativePath?sha(files.get('scripts/hold-validation/mat-tracking/negative-taps.json')):null;
audit.delayedQuerySetSha256=delayedPath?sha(files.get('scripts/hold-validation/mat-tracking/delayed-taps.json')):null;
audit.totalBytes=audit.files.reduce((n,f)=>n+f.bytes,0);
const auditPath=path.join(root,'docs/qa/mat-tracking-2026-11-15',`${label}-stage-audit.json`);
fs.mkdirSync(path.dirname(auditPath),{recursive:true});fs.writeFileSync(auditPath,JSON.stringify(audit,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({stage,auditPath,totalBytes:audit.totalBytes,files:audit.files.length,submitted:false}));
