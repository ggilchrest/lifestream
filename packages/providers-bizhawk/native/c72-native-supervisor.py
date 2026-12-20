"""Native-only c72 owner. No Node/backend, account, database or HTTP client.

Only explicitly launched inside the exact pinned read-only image. Stdin carries
two bounded records: public preparation facts, then the approved native bridge
environment. The scoped pairing buffer is never written to a file or stdout.
"""
import argparse
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import secrets
import select
import signal
import stat
import subprocess
import sys
import time
import socket
import struct
import threading
from io import BytesIO
from collections import deque

class OwnedJpegFrame:
    """Assemble pixelflux JPEG stripes into one complete owned viewport."""
    def __init__(self, width, height):
        from PIL import Image
        self.Image, self.width, self.height = Image, width, height
        self.frame_id, self.image, self.rows = None, None, set()

    def accept(self, frame):
        data = bytes(frame)
        start = data.find(b'\xff\xd8', 0, 64)
        if start < 0 or len(data) > 2097152:
            return None
        y, h, frame_id = frame.stripe_y_start, frame.stripe_height, frame.frame_id
        if not all(type(v) is int for v in [y, h, frame_id]) or not 0 <= y < self.height or not 0 < h <= self.height - y:
            return None
        with self.Image.open(BytesIO(data[start:])) as stripe:
            if stripe.size != (self.width, h):
                return None
            if self.frame_id != frame_id:
                self.frame_id, self.image, self.rows = frame_id, self.Image.new('RGB', (self.width, self.height)), set()
            self.image.paste(stripe, (0, y))
            self.rows.update(range(y, y + h))
        if len(self.rows) != self.height:
            return None
        output = BytesIO()
        self.image.save(output, format='JPEG', quality=85)
        self.rows.clear()
        return output.getvalue()

def owned_game_display_size(width, height):
    # The pinned SNES renderer supports raw pixels and its normal8:7 pixel
    # aspect correction. This is display geometry, never scene eligibility.
    return (256 <= width <= 1280 and 224 <= height <= 720
            and any(abs(width / height - aspect) < .02
                    for aspect in [256 / 224, (256 * 8 / 7) / 224]))


class OwnedGameMedia:
    """Observation-only JPEG/Opus from this child's private X/Pulse session.

    Filesystem socket only. No TCP listener, input handler, microphone, clipboard,
    model snapshot, or persistent media file is created.
    """
    def __init__(self, run, pid, start_ticks, env, invocation, pins):
        self.run, self.pid, self.invocation, self.pins = run, pid, invocation, pins
        self.start_ticks = start_ticks
        self.stop = threading.Event()
        self.connection = None
        self.directory = os.open(run / 'evidence', os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
        self.server = None
        bound = False
        try:
            self.server = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
            self.server.bind(f'/proc/self/fd/{self.directory}/media.sock')
            bound = True
            os.chmod('media.sock', 0o600, dir_fd=self.directory)
            self.server.listen(1)
            self.server.settimeout(.5)
            # Native capture libraries use the same already-created private display
            # and sink. Never include the controller pairing environment here.
            for key in ['DISPLAY', 'XAUTHORITY', 'PULSE_SERVER', 'PULSE_COOKIE', 'PULSE_RUNTIME_PATH']:
                os.environ[key] = env[key]
            self.thread = threading.Thread(target=self.serve, daemon=True)
            self.thread.start()
        except Exception:
            if self.server is not None:
                self.server.close()
            if bound:
                os.unlink('media.sock', dir_fd=self.directory)
            os.close(self.directory)
            raise

    def viewport(self):
        from selkies.Xlib import display, X
        from selkies.Xlib.ext import res
        def current_process():
            value = Path(f'/proc/{self.pid}/stat').read_text()
            return int(value[value.rfind(')') + 2:].split()[19]) == self.start_ticks
        if not current_process():
            raise RuntimeError('Owned game process changed')
        connection = display.Display()
        connection.display.socket.settimeout(.5)
        try:
            root = connection.screen().root
            pending, matches, count, owned_sizes = [root], [], 0, []
            while pending and count < 4096:
                window = pending.pop()
                count += 1
                try:
                    pending.extend(window.query_tree().children)
                    ids = connection.res_query_client_ids([{'client': window.id, 'mask': res.LocalClientPIDMask}]).ids
                    owned = len(ids) == 1 and ids[0].spec.mask == res.LocalClientPIDMask and len(ids[0].value) == 1 and int(ids[0].value[0]) == self.pid
                    g = window.get_geometry()
                    if owned and window.get_attributes().map_state == X.IsViewable and len(owned_sizes) < 16:
                        owned_sizes.append([g.width, g.height])
                    if owned and window.get_attributes().map_state == X.IsViewable and owned_game_display_size(g.width, g.height):
                        at = root.translate_coords(window, 0, 0)
                        if at.x >= 0 and at.y >= 0 and at.x + g.width <= 1280 and at.y + g.height <= 720:
                            matches.append((g.width * g.height, at.x, at.y, g.width, g.height))
                except Exception:
                    continue
            if not current_process() or not matches:
                print(json.dumps({'event': 'owned-game-media-viewport-unavailable', 'ownedViewableSizes': owned_sizes}), flush=True)
                raise RuntimeError('Owned game viewport unavailable')
            return min(matches)[1:]
        finally:
            connection.close()

    def serve(self):
        while not self.stop.is_set():
            try:
                client, _ = self.server.accept()
            except socket.timeout:
                continue
            except OSError:
                return
            self.connection = client
            video = audio = None
            phase = 'viewport'
            try:
                from pixelflux import CaptureSettings, ScreenCapture
                from pcmflux import AudioCapture
                from selkies.audio_control import opus_capture_settings
                x, y, width, height = self.viewport()
                metadata = {'schemaVersion': 'ct-live-media/1', 'runId': self.run.name,
                            'invocation': self.invocation, 'pinsDigest': self.pins,
                            'width': width, 'height': height, 'sampleRate': 48000, 'channels': 2}
                self.packet(client, 1, json.dumps(metadata, separators=(',', ':')).encode())
                frames, sounds, lock, changed = deque(maxlen=1), deque(maxlen=8), threading.Lock(), threading.Event()
                assembled = OwnedJpegFrame(width, height)
                def on_video(frame):
                    if frame is None or self.stop.is_set() or len(frame) > 2097152:
                        return
                    data = assembled.accept(frame)
                    if data is None:
                        return
                    with lock:
                        frames.append(data)
                    changed.set()
                def on_audio(frame):
                    if frame is None or self.stop.is_set() or not 0 < len(frame) <= 4096:
                        return
                    with lock:
                        sounds.append(bytes(frame))
                    changed.set()
                settings = CaptureSettings()
                settings.capture_x, settings.capture_y = x, y
                settings.capture_width, settings.capture_height = width, height
                settings.codec, settings.jpeg_quality, settings.target_fps = 'jpeg', 85, 30.0
                settings.capture_cursor, settings.use_cpu, settings.use_wayland = False, True, False
                settings.video_fullframe, settings.debug_logging = True, False
                settings.video_streaming_mode = True
                phase = 'video-start'
                video = ScreenCapture()
                video.start_capture(on_video, settings)
                audio_settings = opus_capture_settings('lifestream_ct.monitor', 2, 96000, 20.0)
                audio_settings.omit_audio_header, audio_settings.red_distance = True, 0
                phase = 'audio-start'
                audio = AudioCapture()
                audio.start_capture(audio_settings, on_audio)
                phase = 'stream'
                while not self.stop.is_set():
                    changed.wait(.25)
                    changed.clear()
                    with lock:
                        image = frames.pop() if frames else None
                        packets = list(sounds)
                        sounds.clear()
                    if image is not None:
                        self.packet(client, 2, image)
                    for packet in packets:
                        self.packet(client, 3, packet)
            except Exception as error:
                category = type(error).__name__
                if category not in ['RuntimeError', 'ImportError', 'ModuleNotFoundError', 'OSError', 'TimeoutError', 'AttributeError', 'TypeError', 'ValueError']:
                    category = 'Exception'
                print(json.dumps({'event': 'owned-game-media-unavailable', 'phase': phase, 'exceptionClass': category}), flush=True)
                # Media availability never becomes controller authority, and a
                # failed viewer must not terminate a healthy game/control owner.
                pass
            finally:
                for capture in [audio, video]:
                    if capture is not None:
                        try:
                            capture.stop_capture()
                        except Exception:
                            pass
                client.close()
                self.connection = None

    @staticmethod
    def packet(client, kind, payload):
        # One bounded packet may wait for a slow reader. Owner close shuts the
        # socket down; latest-frame/audio queues remain bounded while it waits.
        client.settimeout(None)
        client.sendall(struct.pack('>IB', len(payload) + 1, kind) + payload)

    def close(self):
        self.stop.set()
        self.server.close()
        if self.connection is not None:
            try:
                self.connection.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass
        try:
            os.unlink('media.sock', dir_fd=self.directory)
        finally:
            os.close(self.directory)


IMAGE = None
IMAGE_FILES = {'mono': '/usr/bin/mono-sgen', 'rom': '/opt/ct-input/game.rom',
               'core': '/opt/bizhawk/dll/BizHawk.Emulation.Cores.dll',
               'controller': '/opt/bizhawk/defctrl.json',
               'configFactory': '/opt/ct-input/configuration.py'}
MOUNTED = {'frontend': '/opt/bizhawk/EmuHawk.exe', 'supervisor': '/opt/ct-native/supervisor.py',
           'entry': '/opt/ct-native/entry.lua', 'peer': '/opt/ct-native/peer.lua',
           'expiry': '/opt/ct-native/utc-expiry.lua', 'guiProbe': '/opt/ct-native/gui-probe.py',
           'continuation': '/opt/ct-gameplay/continuation.State'}
# /tmp is the existing writable container tmpfs for UID1000. Keep this
# exclusive private directory; /run is root-owned mode0755 in the launch plan.
ROOT = Path('/tmp/lifestream-ct-native')


def sanity_timing(value=None):
    # Scheduling sanity only; native authority expiry remains separately checked.
    defaults = {'startupOverallTimeoutMs': 120000, 'noProgressTimeoutMs': 60000,
                'inspectionTimeoutMs': 15000, 'cleanupTimeoutMs': 60000}
    maxima = {'startupOverallTimeoutMs': 120000, 'noProgressTimeoutMs': 120000,
              'inspectionTimeoutMs': 30000, 'cleanupTimeoutMs': 120000}
    if value is None:
        return defaults
    if not isinstance(value, dict) or set(value) != set(defaults):
        raise RuntimeError('Native sanity timing unavailable')
    if any(type(v) is not int or not 1 <= v <= maxima[k] for k, v in value.items()):
        raise RuntimeError('Native sanity timing unavailable')
    return dict(value)


def gui_read_budget(timing, now, last_progress, startup_deadline, expires_monotonic, sequence):
    remaining = min(expires_monotonic - now, timing['inspectionTimeoutMs'] / 1000,
                    timing['noProgressTimeoutMs'] / 1000 - (now - last_progress))
    if not sequence:
        remaining = min(remaining, startup_deadline - now)
    if remaining <= 0:
        raise RuntimeError('Native GUI progress deadline')
    return remaining


class GuiReadUnavailable(RuntimeError):
    pass


def probe_native_gui(pid, env, timeout, previous_ticks):
    try:
        probe = subprocess.run(['/lsiopy/bin/python3', MOUNTED['guiProbe'], str(pid)],
                               env=env, check=True, capture_output=True, timeout=timeout)
    except (subprocess.CalledProcessError, subprocess.TimeoutExpired):
        raise GuiReadUnavailable('Native GUI read unavailable') from None
    if len(probe.stdout) > 4096:
        raise RuntimeError('GUI receipt exceeded bound')
    gui = json.loads(probe.stdout)
    if (gui['pid'] != pid or gui['viewable'] is not True or type(gui['startTicks']) is not int
            or previous_ticks is not None and previous_ticks != gui['startTicks']):
        raise RuntimeError('Native GUI attribution changed')
    return gui


def record(timeout=60):
    if not select.select([sys.stdin], [], [], timeout)[0]:
        raise RuntimeError('Native command deadline')
    line = sys.stdin.buffer.readline(65537)
    if not line.endswith(b'\n') or len(line) > 65536:
        raise RuntimeError('Bounded native command required')
    return json.loads(line)


def source_pin(path, expected):
    p = Path(path)
    s = p.lstat()
    if not stat.S_ISREG(s.st_mode) or p.resolve(strict=True) != p or s.st_size > 134217728:
        raise RuntimeError('Native source unavailable')
    with p.open('rb') as f:
        digest = hashlib.file_digest(f, 'sha256').hexdigest()
    if digest != expected:
        raise RuntimeError('Native source pin changed')
    return (s.st_dev, s.st_ino, s.st_size, s.st_mtime_ns, s.st_ctime_ns)


def same_source(path, identity):
    s = Path(path).lstat()
    return stat.S_ISREG(s.st_mode) and (s.st_dev, s.st_ino, s.st_size, s.st_mtime_ns, s.st_ctime_ns) == identity


def copy_pinned_continuation(original, destination, expected_sha, expected_bytes):
    """One bounded independent read-only copy inside this container's tmpfs."""
    if type(expected_bytes) is not int or not 1 <= expected_bytes <= 147717:
        raise RuntimeError('Disposable continuation size unavailable')
    descriptor = os.open(original, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    try:
        before = os.fstat(descriptor)
        if not stat.S_ISREG(before.st_mode) or before.st_size != expected_bytes:
            raise RuntimeError('Disposable continuation source unavailable')
        body = bytearray()
        while len(body) <= expected_bytes:
            part = os.read(descriptor, expected_bytes + 1 - len(body))
            if not part:
                break
            body.extend(part)
        after = os.fstat(descriptor)
        identity = lambda v: (v.st_dev, v.st_ino, v.st_size, v.st_mtime_ns, v.st_ctime_ns)
        if identity(before) != identity(after) or len(body) != expected_bytes or hashlib.sha256(body).hexdigest() != expected_sha:
            raise RuntimeError('Disposable continuation content changed')
        with destination.open('xb') as output:
            output.write(body)
            output.flush()
            os.fchmod(output.fileno(), 0o400)
            os.fsync(output.fileno())
        copied = destination.lstat()
        if (copied.st_dev, copied.st_ino) == (before.st_dev, before.st_ino) or copied.st_nlink != 1 or stat.S_IMODE(copied.st_mode) != 0o400:
            raise RuntimeError('Disposable continuation custody changed')
        return {'bytes': len(body), 'sha256': expected_sha, 'readOnly': True, 'independentCopy': True}
    finally:
        os.close(descriptor)
        if 'body' in locals():
            body[:] = b'\0' * len(body)


def authority_lifetime(value, original_expires_ms, now_ms):
    if (not isinstance(value, dict) or set(value) != {'schemaVersion', 'expiresAt', 'remainingMs'}
            or value['schemaVersion'] not in ('ct-native-authority-lifetime/1', 'ct-native-session-authority-lifetime/1')
            or not isinstance(value['expiresAt'], str)
            or not isinstance(value['remainingMs'], int) or isinstance(value['remainingMs'], bool)
            or not 1 <= value['remainingMs'] <= (28800000 if value.get('schemaVersion') == 'ct-native-session-authority-lifetime/1' else 300000)):
        raise RuntimeError('Original native authority lifetime required')
    import datetime
    expires_ms = datetime.datetime.fromisoformat(value['expiresAt'].replace('Z', '+00:00')).timestamp() * 1000
    if abs(expires_ms - original_expires_ms) > 0.01 or now_ms >= original_expires_ms:
        raise RuntimeError('Native authority expiry changed')
    return value


def preparation_session_duration(prepared, now_ms):
    # A diagnostic duration never supplies authority. Only the exact original
    # native authority permits the larger declared session envelope; both its
    # wall and monotonic expiry continue to fence the native owner below.
    maximum = 120000
    if 'nativeAuthority' in prepared:
        authority_lifetime(prepared['nativeAuthority'], prepared['expiresAtMs'], now_ms)
        maximum = 28800000 if prepared['nativeAuthority']['schemaVersion'] == 'ct-native-session-authority-lifetime/1' else 300000
    value = prepared.get('sessionDurationMs')
    if not isinstance(value, int) or isinstance(value, bool) or not 1 <= value <= maximum:
        raise RuntimeError('Closed native session duration required')
    return value


def validate_preparation(prepare, now_ms):
    if (set(prepare) != {'phase', 'scopeDigest', 'pinsDigest', 'sessionDurationMs', 'expiresAtMs', 'romSha1', 'sourcePins', 'imagePins'} | ({'wakePreparation'} if 'wakePreparation' in prepare else set()) | ({'nativeAuthority'} if 'nativeAuthority' in prepare else set()) | ({'sanityTiming'} if 'sanityTiming' in prepare else set())
        or ('wakePreparation' in prepare and prepare['wakePreparation'] != 'ct50-prefix33/1')
        or prepare['phase'] != 'prepare'
        or not re.fullmatch('[a-f0-9]{64}', prepare['scopeDigest'])
        or not re.fullmatch('[a-f0-9]{64}', prepare['pinsDigest'])
        or set(prepare['sourcePins']) != set(MOUNTED) or set(prepare['imagePins']) != set(IMAGE_FILES)
        or not 0 < prepare['expiresAtMs'] - now_ms <= (28800000 if prepare.get('nativeAuthority', {}).get('schemaVersion') == 'ct-native-session-authority-lifetime/1' else 300000)):
        raise RuntimeError('Closed native preparation facts required')
    preparation_session_duration(prepare, now_ms)
    return prepare


def native_lifetime_current(prepared, started, now_mono, now_wall, expires_mono):
    # New timing removes only the child-start gameplay counter. Original
    # reviewed authority remains bounded on both clocks, including review waits.
    return (now_mono < expires_mono and now_wall * 1000 < prepared['expiresAtMs']
            and ('nativeAuthority' in prepared or now_mono - started < prepared['sessionDurationMs'] / 1000))


def validate_bridge(value, run_directory, prepared, invocation=None):
    if set(value) != {'phase', 'environment'} or value['phase'] != 'launch' or set(value['environment']) != {'LIFESTREAM_BIZHAWK_PAIRING_SECRET', 'LIFESTREAM_BIZHAWK_OPTIONS', 'LIFESTREAM_BIZHAWK_EVIDENCE_FILE'}:
        raise RuntimeError('Only native bridge material accepted')
    env = value['environment']
    import base64
    key = base64.b64decode(env['LIFESTREAM_BIZHAWK_PAIRING_SECRET'], validate=True)
    if len(key) != 32:
        raise RuntimeError('Exact approved native pairing required')
    options = json.loads(env['LIFESTREAM_BIZHAWK_OPTIONS'])
    scope = json.dumps(options['scope'], separators=(',', ':'), ensure_ascii=False).encode()
    if (options['protocol'] != 'lifestream-game-control/1' or options['scopeDigest'] != prepared['scopeDigest']
        or hashlib.sha256(scope).hexdigest() != prepared['scopeDigest'] or options['pinsDigest'] != prepared['pinsDigest']
        or options['frameDirectory'] != str(run_directory / 'frames')
        or env['LIFESTREAM_BIZHAWK_EVIDENCE_FILE'] != str(run_directory / 'evidence/native-evidence.json')
        or options['sessionDurationMs'] != prepared['sessionDurationMs']
        or options['romSha1'] != prepared['romSha1'] or not 1024 <= options['port'] <= 65535):
        raise RuntimeError('Native scoped launch changed')
    if 'nativeAuthority' in prepared:
        original = authority_lifetime(prepared['nativeAuthority'], prepared['expiresAtMs'], time.time() * 1000)
        actual = authority_lifetime(options.get('nativeAuthority'), prepared['expiresAtMs'], time.time() * 1000)
        if actual['remainingMs'] > original['remainingMs']:
            raise RuntimeError('Native custody monotonic allowance increased')
    elif 'nativeAuthority' in options:
        raise RuntimeError('Unreviewed native authority lifetime')
    wake = prepared.get('wakePreparation')
    if 'wakePreparation' in prepared and wake != 'ct50-prefix33/1':
        raise RuntimeError('Unreviewed fixed wake preparation')
    if wake is not None:
        if (wake != 'ct50-prefix33/1' or not isinstance(invocation, str)
            or not re.fullmatch('[a-f0-9]{32}', invocation)
            or options.get('wakePrelude') != {'kind': wake, 'invocationNonce': invocation}):
            raise RuntimeError('Native fixed wake preparation changed')
    elif 'wakePrelude' in options:
        raise RuntimeError('Unreviewed native wake preparation')
    return env


def main():
    if IMAGE is None:
        raise RuntimeError('Reviewed native host image is unavailable')
    parser = argparse.ArgumentParser()
    parser.add_argument('--run-directory', required=True)
    parser.add_argument('--invocation', required=True)
    args = parser.parse_args()
    if os.getuid() != 1000 or not re.fullmatch('[a-f0-9]{32}', args.invocation):
        raise RuntimeError('Owned native identity unavailable')
    run = Path(args.run_directory)
    if not run.is_absolute() or run.resolve(strict=True) != run or not re.fullmatch('[a-f0-9-]{36}', run.name):
        raise RuntimeError('Native custody paths unavailable')
    for name in ['frames', 'evidence']:
        path = run / name
        if path.resolve(strict=True) != path or not path.is_dir() or list(path.iterdir()):
            raise RuntimeError('Fresh native custody required')
    prepare = record()
    validate_preparation(prepare, time.time() * 1000)
    expires_monotonic = time.monotonic() + (prepare['expiresAtMs'] / 1000 - time.time())
    if 'nativeAuthority' in prepare:
        original = authority_lifetime(prepare['nativeAuthority'], prepare['expiresAtMs'], time.time() * 1000)
        expires_monotonic = min(expires_monotonic, time.monotonic() + original['remainingMs'] / 1000)
    timing = sanity_timing(prepare.get('sanityTiming'))
    startup_deadline = min(expires_monotonic, time.monotonic() + timing['startupOverallTimeoutMs'] / 1000)
    last_wall = time.time()
    pins = {**{MOUNTED[k]: v for k, v in prepare['sourcePins'].items()},
            **{IMAGE_FILES[k]: v for k, v in prepare['imagePins'].items()}}
    identities = {p: source_pin(p, v) for p, v in pins.items()}
    if hashlib.sha1(Path(IMAGE_FILES['rom']).read_bytes()).hexdigest() != prepare['romSha1']:
        raise RuntimeError('Native ROM identity changed')
    if time.monotonic() >= expires_monotonic or time.time() * 1000 >= prepare['expiresAtMs']:
        raise RuntimeError('Native approval expired before display credentials')
    os.umask(0o077)
    ROOT.mkdir(mode=0o700)
    continuation_path = Path(MOUNTED['continuation'])
    disposable_continuation = None
    if prepare.get('wakePreparation'):
        continuation_path = ROOT / 'continuation.State'
        disposable_continuation = copy_pinned_continuation(
            MOUNTED['continuation'], continuation_path, prepare['sourcePins']['continuation'], 147717)
        identities[str(continuation_path)] = source_pin(str(continuation_path), disposable_continuation['sha256'])
    for name in ['pulse', 'config', 'cache', 'data', 'empty-system-config', 'working']:
        (ROOT / name).mkdir(mode=0o700)
    env = {'PATH': '/lsiopy/bin:/usr/bin:/bin', 'LANG': 'C.UTF-8', 'LC_ALL': 'C.UTF-8',
           'TZ': 'Etc/UTC', 'XDG_CONFIG_HOME': str(ROOT / 'config'), 'XDG_CACHE_HOME': str(ROOT / 'cache'),
           'XDG_DATA_HOME': str(ROOT / 'data'), 'XDG_CONFIG_DIRS': str(ROOT / 'empty-system-config'),
           'XDG_DATA_DIRS': '/usr/share', 'XDG_RUNTIME_DIR': str(ROOT), 'TMPDIR': '/tmp',
           'LD_LIBRARY_PATH': '/opt/bizhawk/dll:/opt/bizhawk:/usr/lib/x86_64-linux-gnu',
           'MONO_CRASH_NOFILE': '1', 'MONO_WINFORMS_XIM_STYLE': 'disabled', 'LIBGL_ALWAYS_SOFTWARE': '1',
           'GALLIUM_DRIVER': 'llvmpipe', 'LP_NUM_THREADS': '2', 'ALSOFT_DRIVERS': 'pulse',
           'PULSE_COOKIE': str(ROOT / 'pulse-cookie'), 'PULSE_RUNTIME_PATH': str(ROOT / 'pulse'),
           'PULSE_SERVER': 'unix:' + str(ROOT / 'pulse/native'), 'DISPLAY': ':188',
           'XAUTHORITY': str(ROOT / 'Xauthority')}
    # Display-only credentials, created exclusively by future explicit launch.
    (ROOT / 'pulse-cookie').write_bytes(secrets.token_bytes(256))
    subprocess.run(['/usr/bin/xauth', '-f', env['XAUTHORITY'], 'add', ':188', '.', secrets.token_hex(16)],
                   env=env, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=3)
    (ROOT / 'pulse.pa').write_text('.fail\nload-module module-null-sink sink_name=lifestream_ct rate=48000 channels=2\nset-default-sink lifestream_ct\nload-module module-native-protocol-unix socket=' + str(ROOT / 'pulse/native') + ' auth-cookie=' + env['PULSE_COOKIE'] + '\n')
    spec = importlib.util.spec_from_file_location('ct_config_factory', IMAGE_FILES['configFactory'])
    factory = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(factory)
    config = factory.fresh_config(ROOT / 'working')
    config.update(StartPaused=True, AutoLoadLastSaveSlot=False, AutoSaveLastSaveSlot=False,
                  AutosaveSaveRAM=False, RAAutostart=False, DontTryOtherCores=True,
                  DisplayMessages=False, FirstBoot=False)
    config['Rewind']['Enabled'] = False
    config['PreferredCores']['SNES'] = 'Snes9x'
    for row in config['PathEntries']['Paths']:
        p = Path(row['Path'])
        if not p.is_relative_to(ROOT / 'working') or '..' in p.parts:
            raise RuntimeError('Native game path escaped custody')
        p.mkdir(mode=0o700, parents=True, exist_ok=True)
    config_path = ROOT / 'config.json'
    config_path.write_text(json.dumps(config, separators=(',', ':')))
    config_hash = hashlib.sha256(config_path.read_bytes()).hexdigest()
    children = []
    interrupted = False
    media = None
    def stop(_signum, _frame):
        nonlocal interrupted
        interrupted = True
    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGINT, stop)
    try:
        for command, socket in [(['/usr/bin/Xvfb', ':188', '-screen', '0', '1280x720x24', '-nolisten', 'tcp', '-auth', env['XAUTHORITY']], Path('/tmp/.X11-unix/X188')),
                                (['/usr/bin/pulseaudio', '--daemonize=no', '--exit-idle-time=-1', '--use-pid-file=no', '--file=' + str(ROOT / 'pulse.pa')], ROOT / 'pulse/native')]:
            if interrupted or time.monotonic() >= expires_monotonic or time.time() * 1000 >= prepare['expiresAtMs']:
                raise RuntimeError('Native display startup approval expired')
            if socket.exists():
                raise RuntimeError('Native display socket already exists')
            child = subprocess.Popen(command, env=env, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                                     stderr=subprocess.DEVNULL, start_new_session=True)
            children.append(child)
            until = min(startup_deadline, time.monotonic() + 60)
            while not socket.is_socket() and child.poll() is None and time.monotonic() < until and not interrupted:
                time.sleep(.05)
            if not socket.is_socket() or child.poll() is not None or interrupted:
                raise RuntimeError('Native display startup unavailable')
        if interrupted or time.monotonic() >= expires_monotonic or time.time() * 1000 >= prepare['expiresAtMs']:
            raise RuntimeError('Native preparation expired')
        print(json.dumps({'event': 'native-prepared', 'invocation': args.invocation}), flush=True)
        bridge = validate_bridge(record(max(0, startup_deadline - time.monotonic())), run, prepare, args.invocation)
        if interrupted or time.monotonic() >= expires_monotonic or time.time() * 1000 >= prepare['expiresAtMs']:
            bridge.clear()
            raise RuntimeError('Native launch approval expired')
        native_env = {**env, **bridge}
        mono = subprocess.Popen([IMAGE_FILES['mono'], MOUNTED['frontend'], '--config=' + str(config_path),
                                 '--lua=' + MOUNTED['entry'], '--load-state=' + str(continuation_path), IMAGE_FILES['rom']],
                                cwd='/opt/bizhawk', env=native_env, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                                stderr=subprocess.DEVNULL, start_new_session=True)
        bridge.clear()
        native_env.clear()
        children.append(mono)
        started = time.monotonic()
        sequence = 0
        start_ticks = None
        last_gui_progress = started
        while not interrupted and native_lifetime_current(prepare, started, time.monotonic(), time.time(), expires_monotonic):
            wall = time.time()
            if wall < last_wall:
                raise RuntimeError('Native approval clock changed')
            last_wall = wall
            if select.select([sys.stdin], [], [], 0)[0]:
                # The owning backend pipe closed or sent an unexpected command.
                # Never keep an orphan native process after backend custody ends.
                raise RuntimeError('Native owner pipe ended')
            if any(c.poll() is not None for c in children):
                raise RuntimeError('Native owned child ended')
            if not all(same_source(p, identity) for p, identity in identities.items()) or hashlib.sha256(config_path.read_bytes()).hexdigest() != config_hash:
                raise RuntimeError('Native source/configuration changed')
            try:
                remaining = gui_read_budget(timing, time.monotonic(), last_gui_progress,
                                            startup_deadline, expires_monotonic, sequence)
                gui = probe_native_gui(mono.pid, env, remaining, start_ticks)
                start_ticks = gui['startTicks']
            except GuiReadUnavailable:
                # A read timeout/nonzero probe is not identity revocation. Retry
                # only this read, checking children/source/authority next iteration.
                if interrupted or not native_lifetime_current(prepare, started, time.monotonic(), time.time(), expires_monotonic):
                    raise RuntimeError('Native GUI authority ended') from None
                gui_read_budget(timing, time.monotonic(), last_gui_progress,
                                startup_deadline, expires_monotonic, sequence)
                time.sleep(.1)
                continue
            if (interrupted or not native_lifetime_current(prepare, started, time.monotonic(), time.time(), expires_monotonic)
                    or any(c.poll() is not None for c in children)
                    or not all(same_source(p, identity) for p, identity in identities.items())
                    or hashlib.sha256(config_path.read_bytes()).hexdigest() != config_hash):
                raise RuntimeError('Native ownership changed during GUI read')
            if media is None and prepare.get('nativeAuthority', {}).get('schemaVersion') == 'ct-native-session-authority-lifetime/1':
                try:
                    media = OwnedGameMedia(run, mono.pid, start_ticks, env, args.invocation, prepare['pinsDigest'])
                except Exception:
                    pass
            last_gui_progress = time.monotonic()
            sequence += 1
            receipt = {'schemaVersion': 'ct-native-custody/1', 'invocation': args.invocation, 'image': IMAGE,
                       'scopeDigest': prepare['scopeDigest'], 'pinsDigest': prepare['pinsDigest'],
                       'sourcePins': prepare['sourcePins'], 'imagePins': prepare['imagePins'],
                       'sequence': sequence, 'checkedAtMs': int(time.time() * 1000), 'pid': mono.pid,
                       'startTicks': start_ticks, 'viewable': True, 'startupPaused': True, 'configSha256': config_hash}
            if disposable_continuation is not None:
                receipt['disposableContinuation'] = disposable_continuation
            target = run / 'evidence/native-custody.json'
            next_path = target.with_suffix('.next')
            with next_path.open('x') as f:
                json.dump(receipt, f, separators=(',', ':'))
            next_path.replace(target)
            time.sleep(.25)
        return 130 if interrupted else 124
    finally:
        if media is not None:
            media.close()
        failures = []
        cleanup_deadline = time.monotonic() + timing['cleanupTimeoutMs'] / 1000
        for child in reversed(children):
            try:
                if child.poll() is None:
                    os.killpg(child.pid, signal.SIGTERM)
                    try:
                        child.wait(timeout=max(.001, min(20, cleanup_deadline - time.monotonic())))
                    except subprocess.TimeoutExpired:
                        os.killpg(child.pid, signal.SIGKILL)
                        child.wait(timeout=max(.001, min(5, cleanup_deadline - time.monotonic())))
            except ProcessLookupError:
                pass
            except Exception:
                failures.append(child.pid)
        if failures:
            raise RuntimeError('Owned native cleanup incomplete')


if __name__ == '__main__':
    try:
        raise SystemExit(main())
    except Exception:
        # Never include bridge payloads, environment or pairing in diagnostics.
        print('Native-only owner unavailable', file=sys.stderr)
        raise SystemExit(1)
