"""Optional bounded scalar summaries. No model, payload, header or error inputs."""
import atexit,json,math,os,queue,re,stat,threading,time
from pathlib import Path
HOUR=3600000
MAX_BYTES=131072
STAGES={'headerParsedMs','bodyReadStartedMs','bodyReadCompletedMs','jobEnqueuedMs','responseHeadersAttemptedMs','responseHeadersWrittenMs','terminalWriteAttemptedMs','terminalWrittenMs','handlerClosedMs'}
OUTCOMES={'completed','cancelled','deadlineExceeded','providerRejected','ioClosed','unknown'}
IDENTITY=re.compile(r'[a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}:[a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}')
def bounded(value,limit=2147483647):
 return min(limit,max(0,int(value))) if type(value) in (int,float) and math.isfinite(value) else 0

def safe_row(value):
 if type(value) is not dict:return None
 required={'version','side','atMs','requestId','connectionAccepted','requestBodyBytes','frames','samples','outcome'}|STAGES
 if value.keys()!=required:return None
 if value['version']!=1 or value['side']!='server' or value['connectionAccepted'] is not True:return None
 if type(value['requestId']) is not str or len(value['requestId'])!=73 or not IDENTITY.fullmatch(value['requestId']):return None
 if type(value['outcome']) is not str or value['outcome'] not in OUTCOMES:return None
 if type(value['atMs']) is not int or value['atMs']<0:return None
 for key in STAGES|{'requestBodyBytes','frames','samples'}:
  v=value[key]
  if key in STAGES and v is None:continue
  if type(v) is not int or not 0<=v<=(HOUR if key in STAGES else 2147483647):return None
 return dict(value)

class Observer:
 def __init__(self,directory,until_ms=0,wall=lambda:int(time.time()*1000),mono=lambda:time.monotonic()*1000,timers=True):
  self.directory=Path(directory);self.path=self.directory/'sidecar.jsonl';self.temp=self.directory/'sidecar.jsonl.new';self.wall=wall;self.mono=mono
  self.until=until_ms;self.started=mono();self.duration=until_ms-wall() if type(until_ms) is int else 0
  try:private_directory=self._directory_safe()
  except Exception:private_directory=False
  self.enabled=private_directory and 0<self.duration<=HOUR;self.closed=False;self.pending=queue.Queue(32);self.slots=threading.BoundedSemaphore(32);self.io_lock=threading.Lock();self.stop=threading.Event();self.thread=None
  self._prune_temp()
  self._update([]) # Safe stale-file cleanup even when disabled; creates no directory/timer.
  if self.enabled and timers:
   self.thread=threading.Thread(target=self._run,daemon=True);self.thread.start()
 def active(self):return self.enabled and not self.closed and self.wall()<self.until and self.mono()-self.started<self.duration
 def _directory_safe(self):
  st=self.directory.lstat();return stat.S_ISDIR(st.st_mode) and st.st_uid==os.getuid() and stat.S_IMODE(st.st_mode)==0o700
 def _file_safe(self,path=None):
  try:
   st=(self.path if path is None else path).lstat();return stat.S_ISREG(st.st_mode) and st.st_uid==os.getuid() and st.st_nlink==1 and stat.S_IMODE(st.st_mode)==0o600 and st.st_size<=MAX_BYTES
  except FileNotFoundError:return None
 def _remove_safe(self,path):
  try:
   if self._directory_safe() and self._file_safe(path):path.unlink()
  except Exception:pass
 def _remove(self):
  self._remove_safe(self.path);self._remove_safe(self.temp)
 def _prune_temp(self):
  try:
   if not self._directory_safe() or not self._file_safe(self.temp):return
   stale=self.temp.stat().st_mtime*1000<=self.wall()-HOUR
   try:
    rows=[safe_row(json.loads(x)) for x in self.temp.read_text().splitlines() if x]
    stale=stale or any(x is not None and x['atMs']<=self.wall()-HOUR for x in rows)
   except Exception:pass # Partial write uses bounded file mtime as cleanup age.
   if stale:self._remove_safe(self.temp)
  except Exception:pass
 def _update(self,added):
  if not self.io_lock.acquire(False):return
  try:
   if added and not self.active():return
   if not self._directory_safe():return
   safe=self._file_safe()
   if safe is False:return
   rows=[]
   if safe:
    rows=[safe_row(json.loads(x)) for x in self.path.read_text().splitlines() if x]
    if any(x is None for x in rows):return
   previous_count=len(rows)
   rows=[x for x in rows if self.wall()-HOUR<x['atMs']<=self.wall()]
   if not added and len(rows)==previous_count:return
   rows=(rows+added)[-256:]
   text=''.join(json.dumps(x,separators=(',',':'))+'\n' for x in rows)
   while len(text.encode())>MAX_BYTES:
    rows.pop(0);text=''.join(json.dumps(x,separators=(',',':'))+'\n' for x in rows)
   if not text:
    if safe:self.path.unlink()
    return
   created=False
   try:
    fd=os.open(self.temp,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600);created=True
    with os.fdopen(fd,'w') as f:f.write(text)
    self.temp.replace(self.path)
   finally:
    if created:self._remove_safe(self.temp)
  except Exception:pass
  finally:self.io_lock.release()
 def _run(self):
  while not self.stop.wait(min(1,max(.001,self.duration/1000))):
   self.flush()
   if not self.active():break
  if self.enabled:
   with self.io_lock:self._remove()
 def flush(self):
  if not self.active():
   if self.enabled:self.closed=True;self._remove()
   return
  rows=[]
  for _ in range(32):
   try:rows.append(self.pending.get_nowait())
   except queue.Empty:break
  self._update(rows)
 def close(self):
  self.closed=True;self.stop.set()
  if self.enabled:
   with self.io_lock:self._remove()
 def begin(self):
  try:
   if not self.active() or not self.slots.acquire(False):return None
   return Lease(self)
  except Exception:return None

class Lease:
 def __init__(self,observer):
  self.observer=observer;self.started=observer.mono();self.identity=None;self.done=False
  self.row={k:None for k in STAGES};self.row.update(requestBodyBytes=0,frames=0,samples=0,outcome='unknown')
 def identify(self,request_id):
  if type(request_id) is str and len(request_id)==73 and IDENTITY.fullmatch(request_id):self.identity=request_id
 def mark(self,stage):
  if stage in STAGES and self.row[stage] is None:self.row[stage]=bounded(self.observer.mono()-self.started,HOUR)
 def body(self,count):self.row['requestBodyBytes']=bounded(count)
 def terminal(self,outcome):self.row['outcome']=outcome if type(outcome) is str and outcome in OUTCOMES else 'providerRejected'
 def data(self,samples):self.row['frames']=bounded(self.row['frames']+1);self.row['samples']=bounded(self.row['samples']+bounded(samples))
 def finish(self):
  if self.done:return
  self.done=True;self.observer.slots.release()
  if not self.identity or not self.observer.active():return
  self.mark('handlerClosedMs')
  row=safe_row(dict(self.row,version=1,side='server',atMs=self.observer.wall(),requestId=self.identity,connectionAccepted=True))
  if row is None or len(json.dumps(row).encode())>2048:return
  try:self.observer.pending.put_nowait(row)
  except queue.Full:pass
try:until=int(os.environ.get('LIFESTREAM_TTS_LIFECYCLE_UNTIL_MS','0'))
except ValueError:until=0
DIRECTORY=os.environ.get('LIFESTREAM_TTS_LIFECYCLE_DIRECTORY','')
OBSERVER=Observer(DIRECTORY,until) if os.path.isabs(DIRECTORY) else None
if OBSERVER is not None:
 atexit.register(OBSERVER.close)

def begin():
 try:return OBSERVER.begin() if OBSERVER is not None else None
 except Exception:return None

def mark(handler,method,*args):
 # Only adapter-authored scalar inputs; never receive the handler payload/exception.
 try:
  lease=getattr(handler,'_lifecycle',None)
  if lease is not None:getattr(lease,method)(*args)
 except Exception:pass
