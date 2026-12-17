'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {sanitizeIntelbase}=require('../server/breach-redaction.cjs');
test('IntelBase response is allowlisted before browser delivery',()=>{
 const raw={identifier:{accounts:[{password:'secret-one'}]},validator:{registered:[{name:'Fixture',token:'secret-two'}],unregistered:[{hash:'secret-three'}]},data_breaches:{amount:null,results:[{email:'person@example.com',password:'secret-four',hash:'secret-five',source:{name:'Fixture breach',date:'2020'}}]},stealer_logs:{results:[{password:'secret-six'}]},meta:{}};
 const text=sanitizeIntelbase(Buffer.from(JSON.stringify(raw))).toString();
 assert.doesNotMatch(text,/secret-|person@example/);
 const result=JSON.parse(text); assert.equal(result.data_breaches.amount,null); assert.equal(result.meta.cloaked,null); assert.equal(result.data_breaches.results[0].source.name,'Fixture breach');
});
test('malformed IntelBase responses fail closed',()=>{
 assert.equal(sanitizeIntelbase(Buffer.from('not json')).toString(),'null');
 assert.equal(JSON.parse(sanitizeIntelbase(Buffer.from('{"data_breaches":{"results":{}}}'))).data_breaches.results,'invalid');
});

test('IntelBase local result cap is explicit',()=>{
 const input={data_breaches:{amount:51,results:Array.from({length:51},(_,i)=>({source:{name:'Breach '+i},password:'SECRET'}))}};
 const result=JSON.parse(sanitizeIntelbase(Buffer.from(JSON.stringify(input))));
 assert.equal(result.data_breaches.results.length,50); assert.equal(result.data_breaches.results_truncated,true); assert.doesNotMatch(JSON.stringify(result),/SECRET/);
});
