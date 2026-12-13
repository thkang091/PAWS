// Freeze the existing audited bytes into a manually triggered custom-job bundle.
// This script does not submit or upload any job.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../../..');
const label=process.argv[2]||'auto-workflow-v1';
if(!/^[a-z0-9-]+$/.test(label))throw new Error('Use a fresh simple label.');
const originalAuditPath=path.resolve(root,process.argv[3]||'docs/qa/mat-tracking-2026-11-15/auto-probe-v1-stage-audit.json');
if(path.dirname(originalAuditPath)!==path.join(root,'docs','qa','mat-tracking-2026-11-15'))throw new Error('Use an audit in the mat-tracking QA directory.');
const original=JSON.parse(fs.readFileSync(originalAuditPath,'utf8'));
const source=path.resolve(root,original.stage),stage=path.join(root,'.expo',`mat-validation-${label}-cloud`);
const sha=data=>crypto.createHash('sha256').update(data).digest('hex');
const files=new Map();
for(const item of original.files){
  if(item.path.startsWith('/')||item.path.split('/').includes('..'))throw new Error('Invalid audited path');
  const bytes=fs.readFileSync(path.join(source,item.path));
  if(sha(bytes)!==item.sha256||bytes.length!==item.bytes)throw new Error(`Frozen source changed: ${item.path}`);
  files.set(item.path,bytes);
}
const negativeStep=files.has('scripts/hold-validation/mat-tracking/negative-taps.json')?`      - name: Check separately frozen non-mat taps
        run: node scripts/hold-validation/mat-tracking/run-auto.mjs scripts/hold-validation/mat-tracking/manifest.json artifacts/hold-validation/mat-tracking/auto-negative --tracker native/PawsTargetTracker.swift --baseline-source native/TargetRectangleDetector.swift --query-set scripts/hold-validation/mat-tracking/negative-taps.json
`:'';
const delayedStep=files.has('scripts/hold-validation/mat-tracking/delayed-taps.json')?`      - name: Check delayed scan frame transport on actual later frames
        run: node scripts/hold-validation/mat-tracking/run-auto.mjs scripts/hold-validation/mat-tracking/manifest.json artifacts/hold-validation/mat-tracking/auto-delayed --tracker native/PawsTargetTracker.swift --baseline-source native/TargetRectangleDetector.swift --query-set scripts/hold-validation/mat-tracking/delayed-taps.json
`:'';
const workflow=`name: Private mat native validation

# Manually invoked custom job only. No automatic trigger, app build, signing, or deployment.
jobs:
  validate:
    name: Compile and replay actual mat tracking and Auto
    runs_on: macos-medium
    image: macos-tahoe-26.4-xcode-26.4
    steps:
      - uses: eas/checkout
      - name: Typecheck iOS16.4 pair and replay manual tracking
        run: node scripts/hold-validation/mat-tracking/run.mjs scripts/hold-validation/mat-tracking/manifest.json artifacts/hold-validation/mat-tracking --tracker native/PawsTargetTracker.swift --ios-typecheck-source native/PawsObjectTracker.swift
      - name: Compare live Auto with the old single-frame heuristic
        run: node scripts/hold-validation/mat-tracking/run-auto.mjs scripts/hold-validation/mat-tracking/manifest.json artifacts/hold-validation/mat-tracking/auto --tracker native/PawsTargetTracker.swift --baseline-source native/TargetRectangleDetector.swift
${negativeStep}${delayedStep}      - name: Retain actual native outputs and provenance
        uses: eas/upload_artifact
        if: \${{ always() }}
        with:
          type: other
          name: mat-native-validation
          path: artifacts/hold-validation/mat-tracking/**
`;
files.set('.eas/workflows/mat-validation.yml',Buffer.from(workflow));
if(fs.existsSync(stage)&&fs.readdirSync(stage).length)throw new Error('Preserve earlier stages; use a fresh label.');
for(const [name,bytes] of files){const destination=path.join(stage,name);fs.mkdirSync(path.dirname(destination),{recursive:true});fs.writeFileSync(destination,bytes,{flag:'wx'});}
const audit={...original,createdAt:new Date().toISOString(),stage:path.relative(root,stage).split(path.sep).join('/'),submitted:false,
  executionKind:'manually-triggered-eas-custom-workflow',workflowPath:'.eas/workflows/mat-validation.yml',
  originalFrozenAudit:path.relative(root,originalAuditPath).split(path.sep).join('/'),originalFrozenAuditSha256:sha(fs.readFileSync(originalAuditPath)),
  originalSourceBytesUnchanged:true,noAutomaticTriggers:true,noAppBuildJob:true,noAppSigning:true,noAppDeployment:true,
  files:[...files].map(([name,bytes])=>({path:name,bytes:bytes.length,sha256:sha(bytes)}))};
audit.totalBytes=audit.files.reduce((sum,file)=>sum+file.bytes,0);
const auditPath=path.join(root,'docs/qa/mat-tracking-2026-11-15',`${label}-stage-audit.json`);
fs.writeFileSync(auditPath,JSON.stringify(audit,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({stage,auditPath,totalBytes:audit.totalBytes,files:audit.files.length,submitted:false}));
