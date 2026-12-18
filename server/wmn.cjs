'use strict';
// WhatsMyName data, CC BY-SA 4.0. Only simple HTTPS GET checks are supported.
const data=require('./catalog/whatsmyname.json');
function eligible(x) {
  if (!x || x.protection || x.headers || x.post_body || x.strip_bad_char || !x.e_string || !x.m_string || /[{}]/.test(x.e_string+x.m_string)) return false;
  const raw=String(x.uri_check||'');
  if ((raw.match(/\{account\}/g)||[]).length!==1 || /[{}]/.test(raw.replace('{account}',''))) return false;
  try { const u=new URL(raw.replace('{account}','latticecheck')); return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&!raw.split('/')[2].includes('{account}')&&Boolean(u.hostname); } catch { return false; }
}
const sites=data.sites.map((x,id)=>({...x,id})).filter(eligible);
const byId=new Map(sites.map(x=>[x.id,x]));
function buildUrl(id,handle) {
  const s=byId.get(id); if(!s || typeof handle!=='string' || !/^[A-Za-z0-9_.-]{1,64}$/.test(handle)) throw Object.assign(new Error('Invalid site or username'),{status:400});
  return {site:s,url:s.uri_check.replace('{account}',encodeURIComponent(handle))};
}
function classify(s,status,body) {
  if(status===401||status===403)return 'blocked';
  if(status===429)return 'rate_limited';
  if(status>=500)return 'unavailable';
  const yes=status===s.e_code&&body.includes(s.e_string), no=status===s.m_code&&body.includes(s.m_string);
  return yes&&!no?'candidate':no&&!yes?'not_found':'inconclusive';
}
// the human-facing profile URL (uri_pretty when the catalog has one) so
// merged username rows link to the profile page rather than an API endpoint.
function profileUrl(id,handle) {
  const s=byId.get(id); if(!s || typeof handle!=='string' || !/^[A-Za-z0-9_.-]{1,64}$/.test(handle)) return null;
  const raw=typeof s.uri_pretty==='string'&&s.uri_pretty.includes('{account}')?s.uri_pretty:s.uri_check;
  try { const u=new URL(raw.replace('{account}',encodeURIComponent(handle))); return u.protocol==='https:'?u.href:null; } catch { return null; }
}
module.exports={sites,buildUrl,classify,profileUrl,totalDefinitions:data.sites.length};
