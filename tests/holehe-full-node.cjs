'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
// Fake runner: consumes the stdin JSON line and prints a fixed response.
// Windows batch wrappers are spawned through cmd.exe by server/holehe.cjs,
// so the adapter test runs on both Windows and POSIX.
function writeFake(dir,name,response){
 const file=path.join(dir,name);
 if(process.platform==='win32')fs.writeFileSync(file,'@echo off\r\nfindstr /r ".*" >nul\r\necho '+response+'\r\n');
 else fs.writeFileSync(file,'#!/bin/sh\ncat >/dev/null\nprintf \'%s\\n\' \''+response+'\'\n',{mode:0o700});
 return file;
}
function writeSlowFake(dir,name){
 const file=path.join(dir,name);
 if(process.platform==='win32')fs.writeFileSync(file,'@echo off\r\nfindstr /r ".*" >nul\r\nping -n 20 127.0.0.1 >nul\r\n');
 else fs.writeFileSync(file,'#!/bin/sh\ncat >/dev/null\nsleep 20\n',{mode:0o700});
 return file;
}
test('Node adapter accepts a multi-module runner result, without an external network call',async()=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'lattice-holehe-'));
 const fake=writeFake(dir,process.platform==='win32'?'fake-python.cmd':'fake-python','{"results":[{"platform":"one","state":"unknown","contract":"status","attempted":true,"method":"Status-only module: no response-content validation in this build; unknown"},{"platform":"two","state":"reported","contract":"content","attempted":true,"method":"Holehe provider response, content-inspected module (unverified)"},{"platform":"three","state":"negative","contract":"content","attempted":true,"method":"Holehe provider response, content-inspected module (unverified)"},{"platform":"four","state":"unknown","contract":"excluded","attempted":true,"method":"Excluded in this build"}],"catalogCount":4,"contractCounts":{"content":2,"status":1,"excluded":1},"notChecked":0,"rejected":0}');
 process.env.LATTICE_HOLEHE_PYTHON=fake;const {holeheCheck}=require('../server/holehe.cjs');
 try{const r=await holeheCheck('synthetic@example.com');assert.equal(r.results.length,4);assert.equal(r.results[1].state,'reported');assert.equal(r.results[2].state,'negative');assert.deepEqual(r.contractCounts,{content:2,status:1,excluded:1});}
 finally{delete process.env.LATTICE_HOLEHE_PYTHON;fs.rmSync(dir,{recursive:true,force:true});}});

test('Node adapter rejects duplicate platforms instead of inflating counts',async()=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'lattice-holehe-'));
 const fake=writeFake(dir,process.platform==='win32'?'fake-python.cmd':'fake-python','{"results":[{"platform":"dup","state":"reported"},{"platform":"dup","state":"reported"}],"catalogCount":2}');
 process.env.LATTICE_HOLEHE_PYTHON=fake;const {holeheCheck}=require('../server/holehe.cjs');
 try{await assert.rejects(holeheCheck('synthetic@example.com'),/invalid response|HOLEHE_BAD_RESPONSE/);}
 finally{delete process.env.LATTICE_HOLEHE_PYTHON;fs.rmSync(dir,{recursive:true,force:true});}});

test('Node adapter rejects malformed runner output',async()=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'lattice-holehe-'));
 const fake=writeFake(dir,process.platform==='win32'?'fake-python.cmd':'fake-python','{"results": not json');
 process.env.LATTICE_HOLEHE_PYTHON=fake;const {holeheCheck}=require('../server/holehe.cjs');
 try{await assert.rejects(holeheCheck('synthetic@example.com'),/invalid response/);}
 finally{delete process.env.LATTICE_HOLEHE_PYTHON;fs.rmSync(dir,{recursive:true,force:true});}});

test('Node adapter passes an unknown-only result through; the ok/unavailable gate is client-side',async()=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'lattice-holehe-'));
 const fake=writeFake(dir,process.platform==='win32'?'fake-python.cmd':'fake-python','{"results":[{"platform":"a","state":"unknown","contract":"status","attempted":true,"method":"Status-only module"},{"platform":"b","state":"unknown","contract":"excluded","attempted":false,"method":"Module unavailable in this environment; not checked"}],"catalogCount":2,"contractCounts":{"content":0,"status":1,"excluded":1},"notChecked":1,"rejected":0}');
 process.env.LATTICE_HOLEHE_PYTHON=fake;const {holeheCheck}=require('../server/holehe.cjs');
 try{const r=await holeheCheck('synthetic@example.com');assert.equal(r.results.length,2);assert.ok(r.results.every(x=>x.state==='unknown'));assert.equal(r.notChecked,1);}
 finally{delete process.env.LATTICE_HOLEHE_PYTHON;fs.rmSync(dir,{recursive:true,force:true});}});

test('Node adapter cancellation aborts the child process',async()=>{const dir=fs.mkdtempSync(path.join(os.tmpdir(),'lattice-holehe-'));
 const fake=writeSlowFake(dir,process.platform==='win32'?'fake-python.cmd':'fake-python');
 process.env.LATTICE_HOLEHE_PYTHON=fake;const {holeheCheck}=require('../server/holehe.cjs');
 const ac=new AbortController();
 try{const p=holeheCheck('synthetic@example.com',ac.signal);setTimeout(()=>ac.abort(),400);
  await assert.rejects(p,(e)=>e.code==='ABORT_ERR');}
 finally{delete process.env.LATTICE_HOLEHE_PYTHON;ac.abort();fs.rmSync(dir,{recursive:true,force:true});}});
