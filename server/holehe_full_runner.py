"""Run installed Holehe 1.61 modules with bounded, pinned public-IP HTTPS.
Catalog modules are discovered from the installed package. Destinations must be
literal HTTPS hosts present in the corresponding pinned module's source.

Response-contract honesty (fix spec S1): a successful HTTP status alone is
never proof of registration or non-registration. Only modules whose vendored
source inspects response CONTENT (r.json()/r.text) when deciding existence may
reach reported/negative, and only when every observed status is 2xx, the module
did not report rate limiting, and it returned exactly one verdict. The vendored
github module decides "not registered" from a bare HTTP 200 and is excluded by
name: it stays unknown in this build. Status-only modules (axonaut,
bodybuilding, laposte, nike, odnoklassniki, office365 in holehe 1.61) and every
failed, blocked or ambiguous check stay unknown. Contract classes come from a
static audit of the vendored sources, not from live provider verification; see
README.md (Holehe section).
"""
import asyncio, contextlib, contextvars, importlib, inspect, io, ipaddress, json, pkgutil, re, socket, sys
import httpx
from holehe import modules
policy=contextvars.ContextVar('policy')
MAX_RESPONSE=512*1024
# bounded concurrency and per-module timeouts. 123 modules / 10 slots with
# a 9 s ceiling keeps the worst case near two minutes, inside the 210 s cap.
CONCURRENCY=10
CLIENT_TIMEOUT=7
MODULE_TIMEOUT=9
# Module name -> Holehe package folder (social_media, shopping, porn, ...).
# Filled by discover(); used only as display metadata for grouping results.
CATEGORIES={}
HOSTNAME=re.compile(r'^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$')
def safe_domain(value):
 if not isinstance(value,str):return None
 v=value.strip().lower()
 if v.startswith('www.'):v=v[4:]
 return v if HOSTNAME.match(v) else None
CONTENT_READ=re.compile(r'\.json\s*\(|\.text\b|\.aread\s*\(')

def contract_of(name,source):
 # github decides its negative verdict from a bare 200 page (fix spec S1):
 # excluded by name regardless of any content reads elsewhere in the module.
 if name=='github':return 'excluded'
 return 'content' if CONTENT_READ.search(source) else 'status'
async def public_ip(host):
 records=await asyncio.wait_for(asyncio.get_running_loop().getaddrinfo(host,443,type=socket.SOCK_STREAM),5)
 ips=[]
 for r in records:
  ip=ipaddress.ip_address(r[4][0].split('%')[0]); ip=ip.ipv4_mapped if isinstance(ip,ipaddress.IPv6Address) and ip.ipv4_mapped else ip
  if not ip.is_global or ip.is_multicast or ip.is_reserved or ip.is_loopback or ip.is_link_local: raise ValueError('private or reserved address')
  ips.append(ip.compressed)
 if not ips: raise ValueError('unresolved')
 return ips[0]
class Stream(httpx.AsyncByteStream):
 def __init__(self,s,t):self.s=s;self.t=t
 async def __aiter__(self):
  size=0
  async for c in self.s:
   size+=len(c)
   if size>MAX_RESPONSE:raise ValueError('response limit')
   yield c
 async def aclose(self):
  try:await self.s.aclose()
  finally:await self.t.aclose()
class Pinned(httpx.AsyncBaseTransport):
 async def handle_async_request(self,req):
  p=policy.get(); host=req.url.host.lower(); method=req.method.upper()
  if req.url.scheme!='https' or req.url.port not in (None,443) or req.url.username or req.url.password or host not in p['hosts'] or method not in ('GET','POST','HEAD'):raise ValueError('destination denied')
  ip=await public_ip(host); headers=httpx.Headers(req.headers);headers['Host']=host;headers['Accept-Encoding']='identity'; ext=dict(req.extensions);ext['sni_hostname']=host
  pinned=httpx.Request(method,req.url.copy_with(host=ip),headers=headers,stream=req.stream,extensions=ext)
  transport=httpx.AsyncHTTPTransport(verify=True,trust_env=False,retries=0,http2=False)
  try:
   res=await transport.handle_async_request(pinned);p['statuses'].append(res.status_code)
   if res.status_code in (301,302,303,307,308):raise ValueError('redirect denied')
   if res.headers.get('content-encoding','identity').lower() not in ('','identity') or int(res.headers.get('content-length','0') or '0')>MAX_RESPONSE:raise ValueError('response limit')
   res.stream=Stream(res.stream,transport);return res
  except BaseException:
   await transport.aclose();raise

def discover():
 found=[]
 for info in pkgutil.walk_packages(modules.__path__,modules.__name__+'.'):
  if info.ispkg:continue
  name=info.name.rsplit('.',1)[-1]
  parts=info.name.split('.')
  CATEGORIES[name]=parts[-2] if len(parts)>=4 else 'other'
  try:
   mod=importlib.import_module(info.name); fn=getattr(mod,name);source=inspect.getsource(mod)
   if not inspect.iscoroutinefunction(fn):continue
   hosts=set(re.findall(r'https://([A-Za-z0-9.-]+)(?=[:/\'"?#\s])',source,flags=re.I))
   found.append((name,fn,{x.lower() for x in hosts},contract_of(name,source)))
  except Exception:found.append((name,None,set(),'status'))
 return sorted(found,key=lambda x:x[0])
async def main(email):
 entries=discover(); sem=asyncio.Semaphore(CONCURRENCY)
 async def check(name,fn,hosts,contract):
  out=[];rec={'hosts':hosts,'statuses':[]};state='unknown';attempted=bool(fn and hosts);method='Check failed, blocked or ambiguous; unknown';reason='failed'
  if attempted:
   async with sem:
    token=policy.set(rec)
    try:
     # Per-module client isolates cookies and concurrent requests.
     async with httpx.AsyncClient(transport=Pinned(),timeout=CLIENT_TIMEOUT,follow_redirects=False,trust_env=False) as client:
      await asyncio.wait_for(fn(email,client,out),MODULE_TIMEOUT)
     ok_statuses=bool(rec['statuses']) and all(200<=s<300 for s in rec['statuses'])
     if len(out)==1 and out[0].get('rateLimit') is False and type(out[0].get('exists')) is bool and ok_statuses and contract=='content':
      state='reported' if out[0]['exists'] else 'negative'
      method='Holehe provider response, content-inspected module (unverified)';reason='content'
     elif contract=='excluded':
      method='Excluded in this build: the vendored module cannot be interpreted reliably; unknown';reason='excluded'
     elif contract=='status':
      method='Status-only module: no response-content validation in this build; unknown';reason='status_only'
     elif not ok_statuses:
      method='Blocked, rate-limited or errored response; unknown';reason='blocked'
     elif len(out)==1 and out[0].get('rateLimit') is True:
      method='Provider rate-limited the check; unknown';reason='rate_limited'
     else:
      method='No single interpretable verdict; unknown';reason='ambiguous'
    except asyncio.TimeoutError:
     method='Check timed out; unknown';reason='timeout'
    except Exception:
     method='Check failed, blocked or ambiguous; unknown';reason='failed'
    finally:policy.reset(token)
  else:
   method='Module unavailable in this environment; not checked';reason='not_checked'
  item={'platform':name,'state':state,'contract':contract,'attempted':attempted,'method':method,'reason':reason,'category':CATEGORIES.get(name,'other')}
  # Display metadata only: the site's own domain as declared by the module.
  # Recovery hints (masked phone numbers / addresses) are never forwarded.
  domain=safe_domain(out[0].get('domain')) if len(out)==1 and isinstance(out[0],dict) else None
  if domain:item['domain']=domain
  return item
 with contextlib.redirect_stdout(io.StringIO()):
  raw=await asyncio.gather(*(check(*x) for x in entries))
 # Structural validation: reject malformed or duplicate entries instead of
 # inflating counts (fix spec S1).
 seen=set();results=[];rejected=0
 for x in sorted(raw,key=lambda z:str(z.get('platform',''))):
  p=x.get('platform')
  if not isinstance(p,str) or not p or len(p)>80 or p in seen or x.get('state') not in ('reported','negative','unknown') or x.get('contract') not in ('content','status','excluded') or not isinstance(x.get('attempted'),bool):rejected+=1;continue
  seen.add(p);results.append(x)
 counts={'content':sum(1 for e in entries if e[3]=='content'),'status':sum(1 for e in entries if e[3]=='status'),'excluded':sum(1 for e in entries if e[3]=='excluded')}
 return {'results':results,'catalogCount':len(entries),'contractCounts':counts,'notChecked':sum(1 for x in results if x['attempted'] is False),'rejected':rejected,'warning':'Unverified upstream checks; blocked, unsupported and ambiguous results are unknown. Status-only and excluded modules stay unknown. Recovery requests may generate notices.'}
if __name__=='__main__':
 try:
  line=sys.stdin.buffer.readline(4097)
  if len(line)>4096:raise ValueError()
  email=json.loads(line).get('email')
  if not isinstance(email,str) or len(email)>254 or email.count('@')!=1 or any(ord(c)<32 for c in email):raise ValueError()
  print(json.dumps(asyncio.run(asyncio.wait_for(main(email),210)),separators=(',',':')),flush=True)
 except Exception:
  print(json.dumps({'error':'Holehe unavailable or timed out; no negative conclusion can be drawn.'}),flush=True);sys.exit(1)
