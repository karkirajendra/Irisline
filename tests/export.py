"""Inspect the decoded result of the 48-frame fixture, independent of the app."""
import sys
import cv2

v = cv2.VideoCapture(sys.argv[1])
red = []
halves = []
while True:
    ok, img = v.read()
    if not ok:
        break
    b, g, r = cv2.split(img)
    overlay = (r > 185) & (b < 85) & (g < 85)
    red.append(int(overlay.sum()))
    half = img.shape[1] // 2
    halves.append((overlay[:, :half].sum(), overlay[:, half:].sum()))
assert len(red) == 48, red
assert all(v == 0 for v in red[14:22] + red[34:40]), red
assert all(v > 10 for v in red[:14]+red[22:34]), red
# The mirrored left-side tap at 3.5s selects the right-hand face in the unmirrored export.
assert all(right > left for left, right in halves[42:]), halves[42:]
print('Selected subject retained from frame 43 onward.')
print('Blank and dim frames clear. Overlay present before and after loss.')
