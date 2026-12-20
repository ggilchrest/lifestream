"""Read-only XRes attribution for the exact owned Mono child; no input."""
import json
import sys
from pathlib import Path
from selkies.Xlib import display, X
from selkies.Xlib.ext import res

pid = int(sys.argv[1])
before = Path(f'/proc/{pid}/stat').read_text()
connection = display.Display()
connection.display.socket.settimeout(.5)
pending = [connection.screen().root]
found = False
count = 0
while pending and count < 4096:
    window = pending.pop()
    count += 1
    try:
        values = connection.res_query_client_ids([{'client': window.id, 'mask': res.LocalClientPIDMask}]).ids
        owned = len(values) == 1 and values[0].spec.mask == res.LocalClientPIDMask and len(values[0].value) == 1 and int(values[0].value[0]) == pid
        geometry = window.get_geometry()
        if owned and window.get_attributes().map_state == X.IsViewable and geometry.width >= 256 and geometry.height >= 224:
            found = True
            break
        pending.extend(window.query_tree().children)
    except Exception:
        continue
after = Path(f'/proc/{pid}/stat').read_text()
def start(stat):
    return stat[stat.rfind(')') + 2:].split()[19]
if not found or start(before) != start(after):
    raise RuntimeError('Owned GUI attribution unavailable')
print(json.dumps({'pid': pid, 'startTicks': int(start(after)), 'viewable': True}))
