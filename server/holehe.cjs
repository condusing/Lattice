'use strict';
const path=require('node:path'),fs=require('node:fs'),{spawn}=require('node:child_process');
const root=path.resolve(__dirname,'..'); let active=false;
// overall ceiling for one run. The runner itself stops at 210 s.
const RUN_TIMEOUT_MS=215000;
const REASONS=new Set(['content','excluded','status_only','rate_limited','blocked','ambiguous','timeout','failed','not_checked']);
const HOST=/^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
const SETUP='Holehe is optional. Install Python 3.11.5 or newer from python.org (on Windows tick "Add python.exe to PATH"), then run start.bat (Windows) or ./start.sh / ./install-holehe.sh (macOS, Linux) again: it installs Holehe offline into .lattice-holehe from vendor/holehe. Restart Lattice afterwards. Until then the email registration checks stay unknown, not negative.';
function pythonPath(){return process.env.LATTICE_HOLEHE_PYTHON||path.join(root,'.lattice-holehe',process.platform==='win32'?'Scripts/python.exe':'bin/python');}
// Availability probe for the UI: no process is started and nothing is sent.
function holeheStatus(){const installed=fs.existsSync(pythonPath());const anon=require('./anonymity.cjs').shared().enabled();return {installed,busy:active,setup:installed?null:SETUP,...(anon?{blockedByAnonymity:true}:{})};}
// Keep only known, bounded fields from each runner row. Optional display
// metadata (category, domain, reason) is dropped when malformed instead of
// failing the whole run; required fields are validated before this.
function cleanRow(x){const out={platform:x.platform,state:x.state};
 if(['content','status','excluded'].includes(x.contract))out.contract=x.contract;
 if(typeof x.attempted==='boolean')out.attempted=x.attempted;
 if(typeof x.method==='string')out.method=x.method.slice(0,200);
 if(typeof x.reason==='string'&&REASONS.has(x.reason))out.reason=x.reason;
 if(typeof x.category==='string'&&/^[a-z_]{1,40}$/.test(x.category))out.category=x.category;
 if(typeof x.domain==='string'&&HOST.test(x.domain))out.domain=x.domain;
 return out;}
function fail(message,code,status=503){return Object.assign(new Error(message),{code,status});}
async function holeheCheck(email,signal){
 if(typeof email!=='string'||email.length>254||!/^[^\s@\x00-\x1f]+@[^\s@\x00-\x1f]+\.[^\s@\x00-\x1f]+$/.test(email))throw fail('A valid email address is required.','HOLEHE_BAD_INPUT',400);
 if(signal?.aborted)throw fail('Request cancelled.','ABORT_ERR',499);
 // Holehe makes its own connections from a Python process that cannot be
 // routed through the anonymity proxy, so it never runs while anonymity is on.
 if(require('./anonymity.cjs').shared().enabled())throw fail('Holehe is off while anonymity is on: it makes its own connections, which cannot go through the proxy. Unknown, not negative.','ANONYMITY_BLOCKED');
 if(active)throw fail('A Holehe check is already running; try again when it finishes.','HOLEHE_BUSY',429);
 const python=pythonPath();
 if(!fs.existsSync(python))throw fail('Holehe is not installed. Run start.bat with Python 3.11.5 or newer, then restart Lattice.','HOLEHE_NOT_INSTALLED');
 active=true;
 return await new Promise((resolve,reject)=>{
  let proc,done=false,output='',timer;const finish=(error,value)=>{if(done)return;done=true;active=false;clearTimeout(timer);signal?.removeEventListener('abort',abort);if(error)reject(error);else resolve(value)};
  const abort=()=>{proc?.kill();finish(fail('Request cancelled.','ABORT_ERR',499))};
  try{
   // Windows batch wrappers (used by the adapter test harness and optional
   // custom runners) cannot be spawned directly; route them through cmd.exe.
   const runner=path.join(__dirname,'holehe_full_runner.py');
   proc=process.platform==='win32'&&/\.(cmd|bat)$/i.test(python)
    ?spawn(process.env.ComSpec||'cmd.exe',['/d','/s','/c','""'+python+'" "'+runner+'""'],{stdio:['pipe','pipe','pipe'],windowsHide:true,windowsVerbatimArguments:true,cwd:root})
    :spawn(python,['-I',runner],{stdio:['pipe','pipe','pipe'],windowsHide:true,cwd:root});
  }catch(_){return finish(fail('Holehe could not start. Re-run start.bat to repair its installation.','HOLEHE_START_FAILED'));}
  timer=setTimeout(()=>{proc.kill();finish(fail('Holehe timed out; no negative conclusion can be drawn.','HOLEHE_TIMEOUT',504));},RUN_TIMEOUT_MS);
  proc.on('error',()=>finish(fail('Holehe could not start. Re-run start.bat to repair its installation.','HOLEHE_START_FAILED')));
  proc.stdout.setEncoding('utf8');proc.stdout.on('data',s=>{output+=s;if(output.length>262144){proc.kill();finish(fail('Holehe returned an oversized response.','HOLEHE_BAD_RESPONSE'))}});
  proc.stderr.on('data',()=>{});proc.stdin.on('error',()=>{});
  proc.on('close',code=>{if(done)return;if(code!==0)return finish(fail('Holehe is unavailable or timed out; no negative conclusion can be drawn.','HOLEHE_UNAVAILABLE'));
   try{const value=JSON.parse(output);const names=Array.isArray(value.results)?value.results.map(x=>x&&x.platform):null;
    if(!Array.isArray(value.results)||value.results.length<1||value.results.length>300||value.results.some(x=>typeof x!=='object'||x===null||typeof x.platform!=='string'||x.platform.length<1||x.platform.length>80||!['reported','negative','unknown'].includes(x.state))||new Set(names).size!==names.length)throw Error('malformed or duplicate runner output');
    value.results=value.results.map(cleanRow);
    finish(null,value)}catch(_){finish(fail('Holehe returned an invalid response.','HOLEHE_BAD_RESPONSE'))}});
  signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)return abort();proc.stdin.end(JSON.stringify({email})+'\n');
 });
}
module.exports={holeheCheck,holeheStatus,SETUP};
