"""Bounded content-free control observation; never receives bodies or exceptions."""
import json,os,re,threading,time
from pathlib import Path
TTL=86400000
MAX=131072
COUNT=256
EVENTS={'connection_accepted','request_header_complete','request_header_rejected','request_header_timeout','capacity_refusal','body_read_begin','body_read_complete','headers_attempt','job_enqueue','request_read_timeout','peer_eof','stream_io_closed','handler_closed'}
EVENTS.update({'background_worker_released','background_cleanup_failed','background_withdrawn'})
EVENTS.update({'foreground_arrived','foreground_admitted','background_cancel_requested','background_cuda_stream_drained'})
REQUEST_ID=re.compile(r'[a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}:[a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}')
class Observation:
 def __init__(self,directory,until_ms,clock=lambda:int(time.time()*1000),timers=True):
  self.directory=Path(directory);self.path=self.directory/'sidecar.jsonl';self.until_ms=until_ms;self.clock=clock;self.lock=threading.Lock();self.stopped=threading.Event()
  if timers:threading.Thread(target=self._cleanup,daemon=True).start()
 def _cleanup(self):
  self._write(None)
  while not self.stopped.wait(60):self._write(None)
 def _write(self,record):
  if not self.lock.acquire(False):return
  try:
   st=self.directory.lstat()
   if not self.directory.is_dir() or self.directory.is_symlink() or st.st_uid!=os.getuid() or st.st_mode&0o777!=0o700:return
   rows=[]
   if self.path.exists():
    st=self.path.lstat()
    if self.path.is_symlink() or not self.path.is_file() or st.st_nlink!=1 or st.st_size>MAX:return
    rows=[json.loads(x) for x in self.path.read_text().splitlines() if x]
   rows=[x for x in rows if type(x.get('atMs')) is int and self.clock()-TTL<=x['atMs']<=self.clock()]
   if record:rows.append(record)
   rows=rows[-COUNT:]
   text=''.join(json.dumps(x,separators=(',',':'))+'\n' for x in rows)
   while len(text.encode())>MAX and rows:
    rows.pop(0);text=''.join(json.dumps(x,separators=(',',':'))+'\n' for x in rows)
   if not text:self.path.unlink(missing_ok=True);return
   temp=self.path.with_suffix('.jsonl.new')
   with temp.open('x') as handle:os.chmod(temp,0o600);handle.write(text)
   temp.replace(self.path)
  except Exception:pass
  finally:self.lock.release()
 def emit(self,event,peer_port,request_id=None,monotonic_ns=None,related_request_id=None):
  if self.clock()>self.until_ms or event not in EVENTS or type(peer_port) is not int or not 0<=peer_port<=65535:return
  row={'atMs':self.clock(),'event':event,'peerPort':peer_port}
  if isinstance(request_id,str) and REQUEST_ID.fullmatch(request_id):row['requestId']=request_id
  if type(monotonic_ns) is int and monotonic_ns>=0:row['monotonicNs']=monotonic_ns
  if isinstance(related_request_id,str) and REQUEST_ID.fullmatch(related_request_id):row['relatedRequestId']=related_request_id
  self._write(row)
 def close(self):self.stopped.set()
try:
 until=int(os.environ.get('LIFESTREAM_TTS_TRANSPORT_OBSERVATION_UNTIL_MS','0'))
 directory=os.environ.get('LIFESTREAM_TTS_TRANSPORT_OBSERVATION_DIRECTORY','')
 OBSERVATION=Observation(directory,until) if until>0 and os.path.isabs(directory) else None
except (ValueError,OSError):OBSERVATION=None

def observe(event,peer_port,request_id=None,monotonic_ns=None,related_request_id=None):
 if OBSERVATION:OBSERVATION.emit(event,peer_port,request_id,monotonic_ns,related_request_id)
