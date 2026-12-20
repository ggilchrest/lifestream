"""Run the actual sidecar with deterministic generator and cleanup gates."""
from array import array
from contextlib import contextmanager
import json
from pathlib import Path
import socket
import sys
import threading
import time
from types import ModuleType, SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "sidecar"))
import voxcpm_sidecar as sidecar

output = threading.Lock()
run_worker = threading.Event()
advance = threading.Event()
cleanup = threading.Event()
stop = threading.Event()
completion_gates = {}
raw_peer = None
private_path = sys.argv[1] if len(sys.argv) > 1 else None
auxiliary_requests = set()
fence_mode = "ready"


def emit(event, **fields):
    with output:
        print(json.dumps(dict(event=event, timeMs=time.monotonic_ns() / 1e6, **fields)), flush=True)


def observe(event, _peer_port, request_id=None, monotonic_ns=None, related_request_id=None):
    if event in ("job_enqueue", "peer_eof", "stream_io_closed", "foreground_arrived", "foreground_admitted", "background_cancel_requested", "background_worker_released", "background_withdrawn", "background_cleanup_failed"):
        emit(event, id=request_id, related=related_request_id, transitionMs=monotonic_ns / 1e6 if monotonic_ns is not None else None)


def cancel(job, reason):
    if job.background and not job.done.is_set() and not job.cancelled.is_set():
        emit("cancel", id=job.request["requestId"], reason=reason)
    cancel_job(job, reason)


def generate(text, *_):
    request_id = sidecar.ACTIVE_JOB.request["requestId"]
    held = text.startswith("Held ")
    emit("generate", id=request_id, label=text)
    try:
        faults={"Timeout foreground.":TimeoutError,"Broken pipe foreground.":BrokenPipeError,"Reset foreground.":ConnectionResetError}
        if text in faults: raise faults[text]("controlled backend error")
        if text in ("Auxiliary submission.", "Capture failure."):
            auxiliary_requests.add(request_id)
            emit("auxiliary_submission", id=request_id)
            if not advance.wait(5):
                raise RuntimeError("fixture auxiliary gate timed out")
            raise RuntimeError("fixture dependency failed after submission")
        if text == "Held before PCM.":
            emit("generation_held", id=request_id)
            if not advance.wait(5):
                raise RuntimeError("fixture generation gate timed out")
            sidecar.check_generation()
        yield SimpleNamespace(__synthetic__=True)
        if text=="Foreground then timeout.": raise TimeoutError("controlled error after PCM")
        if held:
            emit("generation_held", id=request_id)
            if not advance.wait(5):
                raise RuntimeError("fixture generation gate timed out")
            sidecar.check_generation()
    finally:
        emit("cleanup_enter", id=request_id)
        if held and not cleanup.wait(5):
            raise RuntimeError("fixture cleanup gate timed out")
        emit("cleanup_exit", id=request_id)
        if text == "Held cleanup failure." or text == "Foreground cleanup failure.":
            raise ValueError("fixture cleanup failed")


class SyntheticPCM:
    def __mul__(self, _scale):
        return self

    def astype(self, _format):
        return array("h", [1200] * 4800)

class SyntheticRequestScope:
    """Model only the dependency's owner-bound completion; the sidecar owns receipts."""

    def __init__(self, job, model):
        global fence_mode
        assert model is sidecar.MODEL.tts_model
        self.job = job
        self.model = model
        self.mode, fence_mode = fence_mode, "ready"
        self.execution = None
        self.completed = False
        self.consumed = False

    def bind_execution(self, execution):
        assert self.execution is None and execution.job is self.job and execution.model is self.model
        assert execution.permits("run")
        self.execution = execution

    def checkpoint(self, _phase):
        assert self.execution.permits("run")

    def run_owned(self, run):
        self.checkpoint("enter")
        run()
        request_id = self.job.request["requestId"]
        done = threading.Event()
        completion_gates[request_id] = done
        if self.mode in ("ready", "record", "changed"):
            done.set()
        emit("scope_completion_requested", id=request_id)
        if self.mode == "record":
            raise RuntimeError("fixture cannot record request completion")
        if not done.wait(5) or self.mode == "failed":
            raise RuntimeError("fixture request completion unconfirmed")
        if self.mode == "changed":
            sidecar.MODEL.tts_model = object()
        self.completed = True

    def consume_completion(self, execution):
        assert execution is self.execution and execution.permits("run")
        assert self.completed and not self.consumed
        self.consumed = True
        emit("scope_completion_consumed", id=self.job.request["requestId"])


@contextmanager
def select_for_ack(model, scope):
    assert model is scope.model and scope.execution.permits("run")
    yield


@contextmanager
def bind_request(checkpoint):
    checkpoint("before synthetic generation")
    yield


def scope_source():
    # A missing dependency scope refuses the private request before admission.
    return None if fence_mode == "missing" else SyntheticRequestScope


# Handler.generate owns PCM, generator close and errors. The simulator supplies
# only the dependency interface and synthetic waveform, never a wire receipt.
sys.modules["numpy"] = SimpleNamespace(
    isfinite=lambda _: SimpleNamespace(all=lambda: True),
    clip=lambda *_: SyntheticPCM(),
)
if private_path:
    dependency = ModuleType("voxcpm")
    dependency.__path__ = []
    sys.modules["voxcpm"] = dependency
    sys.modules["voxcpm._ack_selector"] = SimpleNamespace(select_for_ack=select_for_ack)
    sys.modules["voxcpm._request_checkpoint"] = SimpleNamespace(bind_request=bind_request)
    sidecar.MODEL = SimpleNamespace(tts_model=object())
sidecar.generate_audio = generate
original_reference = sidecar.synthesis_reference
def synthesis_reference(request):
    if request["text"] == "Fixture failure.":
        raise ValueError("fixture failed before model entry")
    return original_reference(request)
sidecar.synthesis_reference = synthesis_reference
sidecar.observe = observe
cancel_job = sidecar.cancel_job
sidecar.cancel_job = cancel
sidecar.READY = True
sidecar.BACKEND = "pytorch-cuda"  # protocol identity only, no native backend
sidecar.RUNTIME_REVISION = "synthetic-sidecar"
sidecar.MODEL_REVISION = "synthetic-model"


def commands():
    global fence_mode, raw_peer
    events = {"worker": run_worker, "advance": advance, "cleanup": cleanup}
    for line in sys.stdin:
        command = line.strip()
        if command == "reset":
            advance.clear()
            cleanup.clear()
        elif command in events:
            events[command].set()
        elif command.startswith("fence:"):
            fence_mode = command.split(":", 1)[1]
        elif command.startswith("complete:"):
            native_done = completion_gates.get(command.split(":", 1)[1])
            if native_done:
                native_done.set()
        elif command.startswith("open-private:"):
            assert raw_peer is None and private_path
            body = command.removeprefix("open-private:").encode()
            raw_peer = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
            raw_peer.settimeout(4)
            raw_peer.connect(private_path)
            raw_peer.sendall(
                b"POST /v1/tts/synthesize HTTP/1.1\r\nHost: localhost\r\n"
                + f"Content-Length: {len(body)}\r\n\r\n".encode() + body
            )
        elif command == "peer-fin":
            raw_peer.shutdown(socket.SHUT_WR)
        elif command == "peer-reset":
            # Closing an AF_UNIX stream with unread response data gives the
            # peer a real ECONNRESET. TCP's resetAndDestroy is not valid here.
            assert raw_peer.recv(1, socket.MSG_PEEK)
            raw_peer.close()
            raw_peer = None
        elif command.startswith("late:"):
            request_id = command.split(":", 1)[1]
            if request_id in auxiliary_requests:
                emit("late_auxiliary_submission", id=request_id)
        emit("command", name=command)
    stop.set()
    for event in events.values():
        event.set()
    for event in completion_gates.values():
        event.set()


private_listener = sidecar.PrivateSpeechListener(private_path, scope_source) if private_path else None
server = sidecar.ControlServer(("127.0.0.1", 0), sidecar.Handler)
threading.Thread(target=server.serve_forever, daemon=True).start()
threading.Thread(target=commands, daemon=True).start()
emit("ready", port=server.server_port)
run_worker.wait()
try:
    while not stop.is_set():
        sidecar.work_once()
finally:
    if raw_peer is not None:
        raw_peer.close()
    if private_listener is not None:
        private_listener.close()
    server.shutdown()
    server.server_close()
