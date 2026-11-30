# Real mouse drag against the running pet (X11 / XTEST). Measures whether the crab stays under the cursor and where it ends up.
import json, sys, time, urllib.request
from Xlib import X, display
from Xlib.ext import xtest
home = sys.argv[1]; scale = int(sys.argv[2]) if len(sys.argv) > 2 else 5
info = json.load(open(home + '/daemon.json'))
def state():
    r = urllib.request.Request('http://127.0.0.1:%d/state' % info['port'], headers={'x-pet-token': info['token']})
    return json.load(urllib.request.urlopen(r, timeout=2))
d = display.Display(':99')
def move(x, y): xtest.fake_input(d, X.MotionNotify, False, x=int(x), y=int(y)); d.sync()
def btn(down): xtest.fake_input(d, X.ButtonPress if down else X.ButtonRelease, 1); d.sync()
def pet(): b = state()['desktop']['bounds']; return b
b = pet(); cx = b['x'] + b['width'] // 2; cy = b['y'] + 150 + 30 * scale        # crab body
move(cx - 20, cy); time.sleep(0.2); move(cx, cy); time.sleep(0.8)              # hover (main polls the cursor, enables mouse input)
btn(True); time.sleep(0.15)
off0 = None; devs = []; jumps = []; prev = None
tx, ty = cx + 420, cy - 260                                                      # drag to the upper right (lifting the crab)
steps = 40
for i in range(1, steps + 1):
    x = cx + (tx - cx) * i / steps; y = cy + (ty - cy) * i / steps
    move(x, y); time.sleep(0.03)
    b = pet(); off = (x - b['x'], y - b['y'])
    if off0 is None and i >= 6: off0 = off
    if off0: devs.append((round(off[0] - off0[0]), round(off[1] - off0[1])))
    if prev and (abs(b['x'] - prev['x']) > 90 or abs(b['y'] - prev['y']) > 90): jumps.append((i, prev['x'], prev['y'], b['x'], b['y']))
    prev = b
print('grab offset', off0, '| deviation of the crab from the cursor during the drag: max', max(abs(a) for a, _ in devs), 'x,', max(abs(c) for _, c in devs), 'y')
print('big jumps while dragging:', jumps)
time.sleep(0.4); mid = pet(); btn(False); t0 = time.time(); track = []
while time.time() - t0 < 4.0:
    time.sleep(0.25); b = pet(); track.append((round(time.time() - t0, 2), b['x'], b['y']))
print('dropped at', (mid['x'], mid['y']), '-> after release:', track[:4], '...', track[-1])
print('moveLog:', json.dumps(state()['pet']['moveLog'][-6:]))
