'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {safeUrl,publicLookup}=require('../server/request.cjs');
test('reserved destinations and mapped addresses are denied',async()=>{
  for(const host of ['0.1.2.3','10.1.2.3','100.64.2.1','169.254.1.1','172.16.0.1','192.168.1.1','192.0.0.2','192.0.2.1','192.88.99.1','198.18.1.1','198.51.100.1','203.0.113.1','224.0.0.1','::1','::ffff:192.0.2.1','2001:db8::1','2001:2::1','fc00::1','fe80::1','ff00::1'])await assert.rejects(()=>publicLookup(host),/Private|denied/,host);
  assert.equal(await publicLookup('8.8.8.8'),'8.8.8.8');assert.equal(await publicLookup('2606:4700:4700::1111'),'2606:4700:4700::1111');
});
test('all request entry points deny URL userinfo and non-default ports',()=>{
  for(const u of ['https://user:pass@api.github.com/','https://api.github.com:8443/'])assert.throws(()=>safeUrl(u),/credentials or non-default ports/);
});
test('DNS timeout and cancellation do not wait indefinitely for resolution',async()=>{
  const dns=require('node:dns').promises,original=dns.lookup;dns.lookup=()=>new Promise(()=>{});
  try{await assert.rejects(()=>publicLookup('example.com',undefined,20),e=>e.code==='ETIMEDOUT');const ac=new AbortController();const p=publicLookup('example.com',ac.signal);ac.abort();await assert.rejects(()=>p,e=>e.code==='ABORT_ERR');}finally{dns.lookup=original;}
});
test('concurrency limiter bounds its waiting queue',async()=>{
  const {Limiter}=require('../server/concurrency.cjs');const limiter=new Limiter(1,'test',1);let release;const running=limiter.run(()=>new Promise(r=>{release=r}));const queued=limiter.run(()=>1);await assert.rejects(()=>limiter.run(()=>2),e=>e.code==='QUEUE_FULL');release();await running;await queued;
});
