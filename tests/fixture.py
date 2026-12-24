"""Construct a silent detector/codec test clip from MediaPipe's real portrait."""
import sys, hashlib, urllib.request
from pathlib import Path
import cv2
import numpy as np

folder = Path(sys.argv[1] if len(sys.argv)>1 else '/tmp')
jpg = folder / 'iris-portrait.jpg'
if not jpg.exists():
    urllib.request.urlretrieve('https://storage.googleapis.com/mediapipe-assets/portrait.jpg', jpg)
if hashlib.sha256(jpg.read_bytes()).hexdigest() != 'a6f11efaa834706db23f275b6115058fa87fc7f14362681e6abe14e82749de3e':
    raise ValueError('Unexpected portrait file')
img = cv2.imread(str(jpg))
a = cv2.resize(img[20:560,140:680],(480,480))
b = cv2.resize(img[20:560,140:680],(240,240))
two = np.zeros_like(a)
two[120:360] = np.hstack([b,b])
out = cv2.VideoWriter(str(folder/'iris-test.webm'),cv2.VideoWriter_fourcc(*'VP80'),12,(480,480))
assert out.isOpened()
for frame,n in [(a,14),(np.zeros_like(a),8),(a,12),(a//10,6),(two,8)]:
    for _ in range(n):
        out.write(frame)
out.release()
# Chromium camera input for the preview and mirror checks.
with (folder/'iris-test.y4m').open('wb') as stream:
    stream.write(b'YUV4MPEG2 W480 H480 F24:1 Ip A1:1 C420jpeg\n')
    pixels = cv2.cvtColor(a, cv2.COLOR_BGR2YUV_I420).tobytes()
    for _ in range(24):
        stream.write(b'FRAME\n'+pixels)

# Resolution stress test. Keep the underlying image fixed, vary its size and position.
out = cv2.VideoWriter(str(folder/'iris-range.webm'),cv2.VideoWriter_fourcc(*'VP80'),10,(1920,1080))
assert out.isOpened()
for x,y,side in [(960,540,290),(1490,330,290),(960,540,160),(960,540,0)]:
    image = np.full((1080,1920,3), 105, np.uint8)
    if side:
        image[y-side//2:y+side//2,x-side//2:x+side//2]=cv2.resize(
            img[20:560,140:680],(side,side),interpolation=cv2.INTER_AREA)
    if x == 1490:
        with (folder/'iris-range.y4m').open('wb') as stream:
            stream.write(b'YUV4MPEG2 W1920 H1080 F24:1 Ip A1:1 C420jpeg\n')
            pixels = cv2.cvtColor(image, cv2.COLOR_BGR2YUV_I420).tobytes()
            for _ in range(8):
                stream.write(b'FRAME\n'+pixels)
    for _ in range(10):
        out.write(image)
out.release()

# Move a fixed portrait horizontally. The camera preview mirrors the input,
# so source motion to the right should be reported as leftward in the preview.
with (folder/'iris-travel.y4m').open('wb') as stream:
    stream.write(b'YUV4MPEG2 W1280 H720 F10:1 Ip A1:1 C420jpeg\n')
    patch = cv2.resize(img[20:560,140:680], (320,320), interpolation=cv2.INTER_AREA)
    for x in [*range(220,1061,40),*range(1020,219,-40),*[None]*8]:
        image = np.full((720,1280,3),105,np.uint8)
        if x is not None:
            image[200:520,x-160:x+160]=patch
        stream.write(b'FRAME\n'+cv2.cvtColor(image,cv2.COLOR_BGR2YUV_I420).tobytes())
