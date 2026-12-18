'use strict';
// Cross-platform launcher (Windows, macOS, Linux): no npm modules, binds the Lattice app only to loopback.
// start.bat (Windows) and start.sh (macOS/Linux) call this; `node launch.cjs` works on its own too.
// Set LATTICE_NO_BROWSER=1 to skip opening a browser.
const BUILD = require('./build-version.json');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const {spawn} = require('node:child_process');
process.chdir(__dirname);
let filePort;
try { filePort = fs.readFileSync(path.join(__dirname, 'PORT.txt'), 'utf8').trim(); }
catch (e) { console.error('Could not read PORT.txt. Extract all files from the ZIP and try again.'); process.exit(1); }
const raw = process.env.PORT || filePort;
if (!/^\d{1,5}$/.test(raw) || Number(raw) < 1 || Number(raw) > 65535) {
 console.error('Invalid port. Edit PORT.txt to contain a number from 1 to 65535.'); process.exit(1);
}
for (const name of ['lattice.html','local-proxy.cjs']) if (!fs.existsSync(path.join(__dirname,name))) {
 console.error('Missing '+name+'. Extract the entire ZIP before starting.'); process.exit(1);
}
const port = Number(raw), url = 'http://127.0.0.1:'+port+'/', launchId = crypto.randomBytes(24).toString('hex');
console.log('Starting Lattice '+BUILD.version+' on '+url+'\nKeep this window open while using Lattice. Press Ctrl+C to stop.\n');
const child = spawn(process.execPath,[path.join(__dirname,'local-proxy.cjs')],{env:{...process.env,PORT:String(port),LATTICE_LAUNCH_ID:launchId},stdio:'inherit',windowsHide:false});
let ready=false,finished=false,attempts=0,timer;
child.on('error',e=>{finished=true;clearTimeout(timer);console.error('Could not start the local server: '+e.message);process.exitCode=1;});
child.on('exit',(code,signal)=>{finished=true;clearTimeout(timer);if(!ready)console.error('Server did not start. If the port is in use, edit PORT.txt and try again.');else console.log('\nLattice server stopped.');if(code!==0 && !signal)process.exitCode=code||1;});
function stop(){if(!finished){console.log('\nStopping Lattice...');child.kill('SIGTERM');}}
process.on('SIGINT',stop);process.on('SIGTERM',stop);
function check(){
 if(finished)return;
 const req=http.get(url+'health',{timeout:1000},res=>{let text='';res.on('data',c=>{text+=c;if(text.length>10000)req.destroy();});res.on('end',()=>{try{let d=JSON.parse(text);if(res.statusCode===200&&d.launchId===launchId){ready=true;console.log('\nLattice is ready at '+url);openBrowser(url);return;}}catch(_){} retry();});});
 req.on('timeout',()=>req.destroy());req.on('error',retry);
}
function openBrowser(target){
 const manual=()=>console.log('Open '+target+' in your browser.');
 if(process.env.LATTICE_NO_BROWSER==='1'){manual();return;}
 let cmd,args;
 if(process.platform==='win32'){cmd='rundll32.exe';args=['url.dll,FileProtocolHandler',target];}
 else if(process.platform==='darwin'){cmd='open';args=[target];}
 else if(process.env.DISPLAY||process.env.WAYLAND_DISPLAY){cmd='xdg-open';args=[target];}
 else{console.log('No graphical session detected.');manual();return;}
 let opener;
 try{opener=spawn(cmd,args,{windowsHide:true,stdio:'ignore',detached:process.platform!=='win32'});}catch(e){console.error('Could not open the browser automatically.');manual();return;}
 opener.on('error',()=>{console.error('Could not open the browser automatically.');manual();});
 opener.on('exit',c=>{if(c){console.error('Could not open the browser automatically.');manual();}});
 if(process.platform!=='win32')opener.unref();
}
function retry(){if(finished||ready)return;if(++attempts>=80){console.error('Startup timed out. Check the messages above, or edit PORT.txt and try again.');child.kill();process.exitCode=1;return;}timer=setTimeout(check,150);}
check();
