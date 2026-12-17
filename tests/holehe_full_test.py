import asyncio, importlib.util, pathlib, unittest
from unittest.mock import patch
path=pathlib.Path(__file__).resolve().parents[1]/'server'/'holehe_full_runner.py'
s=importlib.util.spec_from_file_location('holehe_full_runner',path);r=importlib.util.module_from_spec(s);s.loader.exec_module(r)

def fake_transport_factory(status=200,body=b'{"taken":true}',calls=None):
 import httpx
 class Bytes(httpx.AsyncByteStream):
  async def __aiter__(self):yield body
  async def aclose(self):pass
 class Fake(httpx.AsyncBaseTransport):
  def __init__(self,*a,**kw):self.kw=kw
  async def handle_async_request(self,request):
   if calls is not None:calls.append((request.url.host,request.headers['host'],request.extensions['sni_hostname'],self.kw))
   return httpx.Response(status,stream=Bytes())
  async def aclose(self):pass
 return Fake

async def fake_module(email,client,out):
 # Generic-200 shape: a bare 200 page with no interpretable contract.
 out.append({'name':'x','domain':'example.com','method':'register','frequent_rate_limit':False,'rateLimit':False,'exists':False,'emailrecovery':None,'phoneNumber':None,'others':None})

class TestFull(unittest.IsolatedAsyncioTestCase):
 def test_windows_only_lock_markers_precede_hash_options(self):
  lock=pathlib.Path(__file__).resolve().parents[1]/'vendor'/'holehe'/'requirements.lock'
  lines=lock.read_text().splitlines()
  for name in ('cffi==','pycparser=='):
   line=next(x for x in lines if x.startswith(name))
   self.assertLess(line.index(' ; '),line.index(' --hash='))

 def test_discovery(self):
  x=r.discover();self.assertEqual(len(x),123);self.assertTrue(any(n=='twitter' for n,_,_,_ in x));self.assertEqual(sum(bool(h) for _,_,h,_ in x),120)
  by={n:(f,h,c) for n,f,h,c in x}
  self.assertEqual(by['twitter'][2],'content','twitter inspects response content (json)')
  self.assertEqual(by['github'][2],'excluded','github negative verdict rests on a bare 200; fix spec S1')
  self.assertEqual(by['nike'][2],'status','nike decides on status codes only')
  self.assertEqual(sum(1 for v in by.values() if v[2]=='content'),116)
  self.assertEqual(sum(1 for v in by.values() if v[2]=='status'),6)
 async def test_offline_all_modules_unknown(self):
  async def no_dns(_):raise OSError('offline')
  with patch.object(r,'public_ip',no_dns):result=await r.main('synthetic@example.com')
  self.assertEqual(len(result['results']),123);self.assertTrue(all(x['state']=='unknown' for x in result['results']))
  self.assertEqual(result['contractCounts'],{'content':116,'status':6,'excluded':1})
  self.assertEqual(result['notChecked'],3,'the three host-less modules are not checked')
  self.assertEqual(result['rejected'],0)
 async def test_pinned_transport_host_sni_and_allowlist(self):
  import httpx
  calls=[]
  Fake=fake_transport_factory(body=b'{"taken":true}',calls=calls)
  async def dns(_):return '93.184.216.34'
  only=[x for x in r.discover() if x[0]=='twitter']
  with patch.object(r,'discover',return_value=only),patch.object(r,'public_ip',dns),patch.object(httpx,'AsyncHTTPTransport',Fake):out=await r.main('synthetic@example.com')
  self.assertEqual(out['results'][0]['state'],'reported');self.assertEqual(calls[0][0],'93.184.216.34');self.assertEqual(calls[0][1],calls[0][2]);self.assertTrue(calls[0][3]['verify']);self.assertFalse(calls[0][3]['trust_env'])
  tok=r.policy.set({'hosts':{'example.com'},'statuses':[]})
  try:
   with self.assertRaises(ValueError):await r.Pinned().handle_async_request(httpx.Request('GET','https://127.0.0.1/'))
  finally:r.policy.reset(tok)
 async def test_generic_200_status_only_module_stays_unknown(self):
  # Fix spec S1: a bare 200 page must not become "Reported not registered"
  # for a module whose vendored logic never inspects response content.
  import httpx
  Fake=fake_transport_factory(status=200,body=b'')
  async def dns(_):return '93.184.216.34'
  entries=[('nike',fake_module,{'unite.nike.com'},'status')]
  with patch.object(r,'discover',return_value=entries),patch.object(r,'public_ip',dns),patch.object(httpx,'AsyncHTTPTransport',Fake):
   out=await r.main('synthetic@example.com')
  x=out['results'][0];self.assertEqual(x['state'],'unknown');self.assertEqual(x['contract'],'status');self.assertTrue(x['attempted']);self.assertIn('Status-only',x['method'])
 async def test_github_stays_unknown_on_generic_200(self):
  # Fix spec S1 reproduction: a join page carrying a valid authenticity token
  # followed by a generic HTTP 200 verification page once produced
  # "Reported not registered". The excluded contract must keep it unknown.
  import httpx
  join=b'<html><form><auto-check src="/signup_check/username_probe" value="synthetic1"><auto-check src="/signup_check/email_probe" value="synthetic2"></form></html>'
  Fake=fake_transport_factory(status=200,body=join)
  async def dns(_):return '93.184.216.34'
  real=[x for x in r.discover() if x[0]=='github']
  with patch.object(r,'discover',return_value=real),patch.object(r,'public_ip',dns),patch.object(httpx,'AsyncHTTPTransport',Fake):
   out=await r.main('synthetic@example.com')
  x=out['results'][0];self.assertEqual(x['state'],'unknown');self.assertEqual(x['contract'],'excluded');self.assertTrue(x['attempted']);self.assertIn('Excluded',x['method'])
 async def test_content_module_negative_and_malformed_json(self):
  import httpx
  async def dns(_):return '93.184.216.34'
  real=[x for x in r.discover() if x[0]=='twitter']
  with patch.object(r,'discover',return_value=real),patch.object(r,'public_ip',dns),patch.object(httpx,'AsyncHTTPTransport',fake_transport_factory(body=b'{"taken":false}')):
   out=await r.main('synthetic@example.com')
  self.assertEqual(out['results'][0]['state'],'negative','content-backed negative stays interpretable')
  with patch.object(r,'discover',return_value=real),patch.object(r,'public_ip',dns),patch.object(httpx,'AsyncHTTPTransport',fake_transport_factory(body=b'not json at all')):
   out=await r.main('synthetic@example.com')
  self.assertEqual(out['results'][0]['state'],'unknown','malformed JSON inside a content module stays unknown')
 async def test_blocked_response_stays_unknown(self):
  import httpx
  async def dns(_):return '93.184.216.34'
  real=[x for x in r.discover() if x[0]=='twitter']
  with patch.object(r,'discover',return_value=real),patch.object(r,'public_ip',dns),patch.object(httpx,'AsyncHTTPTransport',fake_transport_factory(status=403,body=b'forbidden')):
   out=await r.main('synthetic@example.com')
  x=out['results'][0];self.assertEqual(x['state'],'unknown');self.assertIn('Blocked',x['method'])
 async def test_partial_results_and_summary_counts(self):
  import httpx
  async def dns(_):return '93.184.216.34'
  real=[x for x in r.discover() if x[0]=='twitter']
  entries=real+[('nike',fake_module,{'unite.nike.com'},'status')]
  with patch.object(r,'discover',return_value=entries),patch.object(r,'public_ip',dns),patch.object(httpx,'AsyncHTTPTransport',fake_transport_factory(body=b'{"taken":true}')):
   out=await r.main('synthetic@example.com')
  states={x['platform']:x['state'] for x in out['results']}
  self.assertEqual(states['twitter'],'reported');self.assertEqual(states['nike'],'unknown')
  self.assertEqual(out['catalogCount'],2);self.assertEqual(out['rejected'],0)
 async def test_duplicate_platform_entries_rejected(self):
  # Fix spec S1: reject duplicates rather than inflating counts.
  real=[x for x in r.discover() if x[0]=='twitter']
  entries=real+real
  with patch.object(r,'discover',return_value=entries):
   out=await r.main('synthetic@example.com')
  self.assertEqual(len(out['results']),1);self.assertEqual(out['rejected'],1)
 async def test_private_dns_denied(self):
  loop=asyncio.get_running_loop()
  async def fake(*a,**k):return [(2,0,0,'',('127.0.0.1',443))]
  with patch.object(loop,'getaddrinfo',fake):
   with self.assertRaises(ValueError):await r.public_ip('example.com')
if __name__=='__main__':unittest.main(verbosity=2)
