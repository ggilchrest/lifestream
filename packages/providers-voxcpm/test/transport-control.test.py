"""Exercise the installed serving classes with synthetic HTTP and worker inputs."""
import json,os,queue,shutil,socket,tempfile,threading,time,unittest,sys
from pathlib import Path
from datetime import datetime,timezone
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'sidecar'))
import voxcpm_sidecar as sidecar
import transport_observation as mod
import lifecycle_observation as lifecycle

class MilestoneObservation(unittest.TestCase):
 def test_phase_timestamps_and_request_links_retain_only_bounded_metadata(self):
  observer=mod.Observation.__new__(mod.Observation)
  rows=[];observer._write=rows.append;observer.clock=lambda:500;observer.until_ms=600
  identity='61420c1f-4e12-43c1-a6be-8e2136bf1b42:cbb69a36-412b-4c27-9b7b-28efde8e0382'
  observer.emit('foreground_admitted',789,identity,612,identity)
  observer.emit('background_cancel_requested',789,identity,'private timestamp','private related request')
  observer.emit('private event',789,identity,900,identity)
  self.assertEqual(rows,[
   {'atMs':500,'event':'foreground_admitted','peerPort':789,'requestId':identity,'monotonicNs':612,'relatedRequestId':identity},
   {'atMs':500,'event':'background_cancel_requested','peerPort':789,'requestId':identity},
  ])

class RequestReadBoundary(unittest.TestCase):
 def setUp(self):
  self.root=tempfile.mkdtemp(prefix='control-observation-');os.chmod(self.root,0o700);self.observer=mod.Observation(self.root,int(time.time()*1000)+60000,timers=False);self.addCleanup(shutil.rmtree,self.root);self.addCleanup(self.observer.close)
  until=int(time.time()*1000)+60000
  self.lifecycle=lifecycle.Observer(self.root,until,timers=False)
  self.addCleanup(self.lifecycle.close)
  lifecycle_port=patch.object(lifecycle,'OBSERVER',self.lifecycle)
  lifecycle_port.start();self.addCleanup(lifecycle_port.stop)
  ports=patch.multiple(sidecar,READY=True,MODEL=None,EVALUATION=None,
   observe=self.observer.emit)
  ports.start();self.addCleanup(ports.stop)
  self.server=sidecar.ControlServer(('127.0.0.1',0),sidecar.Handler)
  self.errors=[];self.server.handle_error=lambda *_:self.errors.append(True)
  self.thread=threading.Thread(target=self.server.serve_forever,daemon=True);self.thread.start()
 def tearDown(self):
  self.server.shutdown();self.server.server_close();self.thread.join(timeout=2);self.assertEqual(self.errors,[])
 def test_complete_synthetic_body_has_http_headers_and_typed_terminal(self):
  with socket.create_connection(self.server.server_address,timeout=7) as connection:
   body=b'{"protocolVersion":"voxcpm.loopback.v1"}'
   connection.sendall(b'POST /v1/tts/synthesize HTTP/1.1\r\nHost: localhost\r\nContent-Length: '+str(len(body)).encode()+b'\r\n\r\n'+body)
   chunks=[]
   while True:
    part=connection.recv(4096)
    if not part:break
    chunks.append(part)
   response=b''.join(chunks)
   self.assertTrue(response.startswith(b'HTTP/1.1 200'))
   self.assertIn(b'connection: close',response.lower())
   self.assertIn(b'"outcome":"malformedRequest"',response)
   rows=[json.loads(x) for x in self.observer.path.read_text().splitlines()];events=[x['event'] for x in rows];self.assertIn('body_read_begin',events);self.assertIn('body_read_complete',events);self.assertIn('headers_attempt',events);self.assertNotIn('job_enqueue',events)
 def test_deliberately_stalled_body_closes_without_http_after_five_seconds(self):
  # Artificial incomplete body, NOT evidence that the incident body stalled.
  with socket.create_connection(self.server.server_address,timeout=7) as connection:
   started=time.monotonic()
   connection.sendall(b'POST /v1/tts/synthesize HTTP/1.1\r\nHost: localhost\r\nContent-Length: 50\r\n\r\n{')
   self.assertEqual(connection.recv(4096),b'')
   elapsed=time.monotonic()-started
   self.assertGreaterEqual(elapsed,4.8);self.assertLess(elapsed,6.8)
   rows=[json.loads(x) for x in self.observer.path.read_text().splitlines()];events=[x['event'] for x in rows];self.assertIn('request_read_timeout',events);self.assertNotIn('headers_attempt',events);self.assertEqual(len({x['peerPort'] for x in rows}),1)
 def test_capacity_refusal_is_explicit_without_dispatch(self):
  for _ in range(8):self.assertTrue(self.server.clients.acquire(False))
  try:
   with socket.create_connection(self.server.server_address,timeout=2) as connection:
    connection.sendall(b'GET /synthetic HTTP/1.0\r\n\r\n')
    try:response=connection.recv(4096)
    except ConnectionResetError:response=b''
    self.assertEqual(response,b'')
   rows=[json.loads(x) for x in self.observer.path.read_text().splitlines()];self.assertEqual([x['event'] for x in rows],['connection_accepted','capacity_refusal'])
  finally:
   for _ in range(8):self.server.clients.release()
 def test_job_enqueue_headers_and_identity_with_fake_worker_only(self):
  import http.client
  class Job:
   def __init__(self,request,port):
    self.background=False;self.worker_started=True;self.cleanup_failed=False
    self.foreground_arrived_ns=None;self.foreground_admitted_ns=None;self.preempted_request_id=None
    self.done=threading.Event();self.done.set();self.cancelled=threading.Event();self.deadline=time.monotonic()+5;self.events=queue.Queue();self.events.put({'kind':'terminal','sequence':0,'outcome':'providerUnavailable','outputSamples':0,'frameCount':0})
   def milestone(self,*_):pass
  with patch.multiple(sidecar,SynthesisJob=Job,
    admit_job=lambda *_:True,cancel_job=lambda *_:None,ADMISSION=threading.Condition()):
   identity='61420c1f-4e12-43c1-a6be-8e2136bf1b42:cbb69a36-412b-4c27-9b7b-28efde8e0382'
   request={'protocolVersion':'voxcpm.loopback.v1','requestId':identity,
    'interactionId':identity.split(':')[0],'correlationId':identity.split(':')[1],
    'deadlineAt':datetime.fromtimestamp(time.time()+5,timezone.utc).isoformat(),
    'voiceBundleKey':'fixture-voice-design','voiceBundleRevision':1,'text':'Synthetic transport check',
    'delivery':{},'format':sidecar.FORMAT}
   connection=http.client.HTTPConnection(*self.server.server_address,timeout=2)
   try:
    connection.request('POST','/v1/tts/synthesize',json.dumps(request))
    response=connection.getresponse();self.assertEqual(response.status,200)
    self.assertIn(b'providerUnavailable',response.read())
   finally:connection.close()
   lifecycle_row=self.lifecycle.pending.get(timeout=2)
   self.assertEqual(lifecycle_row['requestId'],identity)
   self.assertEqual(lifecycle_row['outcome'],'providerRejected')
   self.assertGreater(lifecycle_row['requestBodyBytes'],0)
   self.assertIsNotNone(lifecycle_row['jobEnqueuedMs'])
   self.assertIsNotNone(lifecycle_row['handlerClosedMs'])
   rows=[json.loads(x) for x in self.observer.path.read_text().splitlines()];events=[x['event'] for x in rows];self.assertLess(events.index('job_enqueue'),events.index('headers_attempt'));self.assertEqual(next(x for x in rows if x['event']=='job_enqueue')['requestId'],identity)
 def test_sink_bounds_redaction_and_expiry(self):
  for _ in range(600):self.observer.emit('body_read_begin',12345,'a'*36+':'+'b'*36)
  rows=[json.loads(x) for x in self.observer.path.read_text().splitlines()];self.assertEqual(len(rows),256);self.assertLessEqual(self.observer.path.stat().st_size,131072);self.assertTrue(all('requestId' not in x for x in rows));self.assertEqual(self.observer.path.stat().st_mode&0o777,0o600)
  self.observer.clock=lambda:int(time.time()*1000)+86400001;self.observer.until_ms=self.observer.clock()+10000;self.observer.emit('body_read_complete',12345);self.assertEqual(len(self.observer.path.read_text().splitlines()),1)
if __name__=='__main__':unittest.main()
