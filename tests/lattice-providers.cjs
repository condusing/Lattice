'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const requestModule=require('../server/request.cjs');
let responses=[];
requestModule.request=async (url)=>{
  const next=responses.shift();
  if(next instanceof Error)throw next;
  if (next && typeof next === 'object' && !Buffer.isBuffer(next)) {
    return {status: next.status ?? 200, headers: next.headers || {}, body: Buffer.from(String(next.body ?? ''))};
  }
  return {status:200,headers:{},body:Buffer.from(String(next??''))};
};
const {ftcDailyCheck,parseCsv,normalizeUsPhone,phoneColumnIndex,platformFootprint}=require('../server/providers.cjs');
let testLock=Promise.resolve();
function serial(fn){const wait=testLock;let release;testLock=new Promise(r=>{release=r;});return wait.then(fn).finally(()=>release());}

test('FTC phone normalization accepts supported US formats only',()=>{
  assert.equal(normalizeUsPhone('202-555-0123'),'2025550123');
  assert.equal(normalizeUsPhone('+1 (202) 555-0123'),'2025550123');
  assert.equal(normalizeUsPhone('+44205550123'),null);
});

test('FTC current official CSV filename supplies evidence for the dataset date',()=>serial(async()=>{responses=['<a href="https://www.ftc.gov/sites/default/files/DNC_Complaint_Numbers_2026-11-04.csv">CSV</a>','Company_Phone_Number,Created_Date\n+12025550123,2026-11-03 00:02:53'];const result=await ftcDailyCheck('+12025550123');assert.equal(result.sourceDate,'2026-11-04');assert.match(result.source,/www\.ftc\.gov\/policy-notices/);assert.match(result.datasetSource,/DNC_Complaint_Numbers_2026-11-04\.csv/);}));

test('FTC schema matching compares only the verified phone column',()=>serial(async()=>{
  responses=['<a href="https://www.ftc.gov/sites/default/files/DNC_Complaint_Numbers_2026-11-04.csv">November 4</a>','phone,note\n+1 (202) 555-0123,unrelated 12025550123\n9999999999,202-555-0123'];
  const result=await ftcDailyCheck('+12025550123');
  assert.equal(result.matchCount,1);
  assert.equal(phoneColumnIndex(['complaint_id','caller_phone','notes']),1);
  assert.equal(phoneColumnIndex(['Company_Phone_Number','Created_Date']),0);
}));

test('FTC adapter rejects a malformed or oversized verified dataset as unavailable',()=>serial(async()=>{
  responses=['<a href="https://www.ftc.gov/system/files/attachments/do-not-call-2025-01-01.csv">CSV</a>','foo,bar\n1,2'];
  await assert.rejects(()=>ftcDailyCheck('+12025550123'),/no recognized phone-number column/);
}));

test('FTC adapter rejects unrelated CSV links instead of guessing',()=>serial(async()=>{responses=['<a href="https://example.com/unrelated.csv">CSV</a>'];await assert.rejects(()=>ftcDailyCheck('+15551234567'),/verified official Do Not Call CSV/);}));
test('FTC adapter rejects an official link with an unexpected schema',()=>serial(async()=>{responses=['<a href="https://www.ftc.gov/system/files/attachments/do-not-call.csv">CSV</a>','foo,bar\n1,2'];await assert.rejects(()=>ftcDailyCheck('+15551234567'),/no recognized phone-number column/);}));
test('FTC adapter returns a match with fetched time and no invented source date',()=>serial(async()=>{responses=['<a href="https://www.ftc.gov/system/files/attachments/do-not-call.csv">CSV</a>','phone,date\n+15551234567,2025-01-01'];const result=await ftcDailyCheck('+15551234567');assert.equal(result.matchCount,1);assert.equal(result.sourceDate,null);assert.ok(result.fetchedAt);assert.match(result.datasetSource,/www\.ftc\.gov/);}));
test('CSV parser handles quoted commas without changing provenance',()=>{assert.deepEqual(parseCsv('phone,note\n"+15551234567","reported, consumer"'),[['phone','note'],['+15551234567','reported, consumer']]);});

const documentedFootprintResponse = {
  lookupId: 'lookup-123',
  input: { email: 'person@example.com' },
  footprint: {
    platformsChecked: 20,
    matches: 2,
    socialMatches: 1,
    derivedMatches: 1,
    hits: ['github', 'reddit'],
    results: [
      { platform: 'github', registered: true, method: 'public_api', checkedAt: '2026-11-09T10:00:00Z', identity: 'email', mailboxProvider: false },
      { platform: 'reddit', registered: false, method: 'public_page', checkedAt: '2026-11-09T10:00:01Z', identity: 'email' },
      { platform: 'github', registered: true, identity: 'username' },
      { platform: 'unknown-platform', registered: null, identity: 'email' }
    ],
    lockedPlatforms: ['linkedin']
  },
  meta: { tier: 'pro', modules: ['footprint:email'], instant: false, platformsPending: 3, footprintComplete: false }
};

test('Digital Footprint parses the documented nested footprint response',()=>serial(async()=>{
  responses.push(JSON.stringify(documentedFootprintResponse));
  const result=await platformFootprint({kind:'email',query:'person@example.com',key:'dfp_test_key'});
  assert.equal(result.lookupId,'lookup-123');
  assert.equal(result.identity,'email');
  assert.equal(result.platformsChecked,20);
  assert.equal(result.reportedMatches,2);
  assert.deepEqual(result.reportedHits,['github','reddit']);
  assert.deepEqual(result.results.map((x)=>[x.platform,x.registered]),[['github',true],['reddit',false]]);
  assert.equal(result.partial,true);
  assert.equal(result.complete,false);
  assert.equal(result.platformsPending,3);
  assert.deepEqual(result.lockedPlatforms,['linkedin']);
}));

test('Digital Footprint rejects the old made-up top-level results shape',()=>serial(async()=>{
  responses.push(JSON.stringify({results:[]}));
  await assert.rejects(
    ()=>platformFootprint({kind:'username',query:'alice',key:'dfp_test_key'}),
    (error)=>error.status===502 && error.providerCode==='malformed_response'
  );
}));

for (const [status, code] of [[401,'invalid_api_key'],[402,'quota_exceeded'],[403,'forbidden'],[429,'rate_limit_exceeded']]) {
  test(`Digital Footprint preserves HTTP ${status} and sanitized provider error`,()=>serial(async()=>{
    responses.push({status,body:JSON.stringify({error:{code,message:`safe ${code}`}})});
    await assert.rejects(
      ()=>platformFootprint({kind:'username',query:'alice',key:'dfp_secret_not_logged'}),
      (error)=>{
        assert.equal(error.status,status);
        assert.equal(error.providerCode,code);
        assert.equal(error.upstreamStatus,status);
        assert.doesNotMatch(error.message,/dfp_secret/);
        return true;
      }
    );
  }));
}

test('Digital Footprint classifies malformed JSON as a provider contract error',()=>serial(async()=>{
  responses.push({status:200,body:'{"footprint":'});
  await assert.rejects(
    ()=>platformFootprint({kind:'phone',query:'+12025550123',key:'dfp_test_key'}),
    (error)=>error.status===502 && error.providerCode==='malformed_response'
  );
}));

test('Digital Footprint maps timeout and cancellation without exposing credentials',()=>serial(async()=>{
  responses.push(Object.assign(new Error('Upstream timeout for dfp_secret'),{code:'ETIMEDOUT'}));
  await assert.rejects(
    ()=>platformFootprint({kind:'username',query:'alice',key:'dfp_secret'}),
    (error)=>error.status===504 && error.providerCode==='timeout' && !/dfp_secret/.test(error.message)
  );
  responses.push(Object.assign(new Error('Cancelled'),{code:'ABORT_ERR'}));
  await assert.rejects(
    ()=>platformFootprint({kind:'username',query:'alice',key:'dfp_secret'}),
    (error)=>error.status===499 && error.providerCode==='cancelled'
  );
}));
test('Digital Footprint missing completion metadata remains partial and unknown',()=>serial(async()=>{
  responses.push(JSON.stringify({footprint:{results:[]}}));
  const result=await platformFootprint({kind:'email',query:'person@example.com',key:'dfp_test_key'});
  assert.equal(result.platformsPending,null);assert.equal(result.complete,false);assert.equal(result.partial,true);
}));
