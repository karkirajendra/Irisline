"""Extract a 10 FPS sequence of frames from the OpenFace webcam sample."""
import hashlib
import sys
from pathlib import Path

import cv2

source = Path(sys.argv[1])
if hashlib.sha256(source.read_bytes()).hexdigest() != '18cb0ab4ac4cb2a6fcaecb1099b19855ea89efcb457d52d1c63b3f501b5fdd5f':
    raise ValueError('Expected OpenFace samples/2015-10-15-15-14.avi')
folder = Path(sys.argv[2])
folder.mkdir(exist_ok=True)
video = cv2.VideoCapture(str(source))
for frame in range(842):
    ok, image = video.read()
    if not ok:
        raise ValueError(f'Failed to decode frame {frame}')
    if frame % 3 == 0:
        assert cv2.imwrite(str(folder / f'{frame}.jpg'), image)
video.release()
