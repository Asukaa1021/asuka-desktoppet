"""
Asuka sprite sheet preprocessing v2.
Uses flood-fill from edges to remove only connected black background,
preserving character's dark features (eyes, outlines).
"""
import numpy as np
from PIL import Image
from collections import deque
import os

SRC = "C:/Users/lenovo/Desktop/Gemini_Generated_Image_9oo88s9oo88s9oo8.png"
DST = "C:/Users/lenovo/Desktop/tod/asuka-pet/assets/asuka.png"
DEBUG_DIR = "C:/Users/lenovo/Desktop/tod/asuka-pet/assets"

ROWS = [(81, 347), (607, 882)]
COLS = [(34, 233), (251, 458), (463, 657), (673, 863), (889, 1075)]

def flood_fill_remove_bg(arr):
    """
    Remove dark background using flood-fill from edges.
    Only removes dark pixels that are connected to the image border
    through other dark pixels. Character's dark features stay intact.
    """
    h, w = arr.shape[:2]
    r, g, b, a = arr[:,:,0], arr[:,:,1], arr[:,:,2], arr[:,:,3]

    # Mark potential background: dark AND color-neutral pixels
    # Background ~RGB(10,10,10) → neutral gray
    # Character dark features ~RGB(17,0,0) → reddish, NOT neutral
    dark = (r < 25) & (g < 25) & (b < 25)
    neutral = (np.abs(r.astype(int) - g.astype(int)) < 10) & \
              (np.abs(r.astype(int) - b.astype(int)) < 10) & \
              (np.abs(g.astype(int) - b.astype(int)) < 10)
    is_dark = dark & neutral

    # Flood fill from all 4 edges
    visited = np.zeros((h, w), dtype=bool)
    queue = deque()

    # Seed from edges
    for x in range(w):
        if is_dark[0, x]:
            queue.append((0, x))
            visited[0, x] = True
        if is_dark[h-1, x]:
            queue.append((h-1, x))
            visited[h-1, x] = True
    for y in range(h):
        if is_dark[y, 0]:
            queue.append((y, 0))
            visited[y, 0] = True
        if is_dark[y, w-1]:
            queue.append((y, w-1))
            visited[y, w-1] = True

    # BFS/DFS flood fill
    while queue:
        y, x = queue.popleft()
        for dy, dx in [(-1,0),(1,0),(0,-1),(0,1),(-1,-1),(-1,1),(1,-1),(1,1)]:
            ny, nx = y + dy, x + dx
            if 0 <= ny < h and 0 <= nx < w:
                if is_dark[ny, nx] and not visited[ny, nx]:
                    visited[ny, nx] = True
                    queue.append((ny, nx))

    # Remove only visited (edge-connected) dark pixels
    result = arr.copy()
    result[visited, 3] = 0
    return result

def smart_crop(arr, pad=2):
    """Crop to non-transparent content bounds."""
    alpha = arr[:,:,3]
    rows = np.any(alpha > 0, axis=1)
    cols = np.any(alpha > 0, axis=0)
    if not rows.any() or not cols.any():
        return arr

    y_min = max(0, np.where(rows)[0][0] - pad)
    y_max = min(arr.shape[0]-1, np.where(rows)[0][-1] + pad)
    x_min = max(0, np.where(cols)[0][0] - pad)
    x_max = min(arr.shape[1]-1, np.where(cols)[0][-1] + pad)

    return arr[y_min:y_max+1, x_min:x_max+1]

def process():
    print("=" * 60)
    print("  Asuka Sprite Sheet Processing v2 (Flood Fill)")
    print("=" * 60)

    print(f"\n[1/5] Loading image...")
    img = Image.open(SRC).convert('RGBA')
    src_arr = np.array(img)
    h, w = src_arr.shape[:2]
    print(f"  Size: {w}x{h}")

    print(f"\n[2/5] Extracting {len(ROWS)*len(COLS)} frames from grid...")
    raw_frames = []
    for row_i, (ry1, ry2) in enumerate(ROWS):
        for col_i, (cx1, cx2) in enumerate(COLS):
            frame = src_arr[ry1:ry2+1, cx1:cx2+1].copy()
            raw_frames.append(frame)
    print(f"  Extracted {len(raw_frames)} raw frames")

    print(f"\n[3/5] Removing black background via flood-fill...")
    clean_frames = []
    for i, frame in enumerate(raw_frames):
        cleaned = flood_fill_remove_bg(frame)
        cleaned = smart_crop(cleaned)
        clean_frames.append(cleaned)

        # Save debug
        fh, fw = cleaned.shape[:2]
        dark_kept = ((cleaned[:,:,0] < 25) & (cleaned[:,:,1] < 25) & (cleaned[:,:,2] < 25) & (cleaned[:,:,3] > 0)).sum()
        print(f"    Frame {i}: {fw}x{fh}, dark pixels kept: {dark_kept}")

    print(f"\n[4/5] Unifying frame sizes...")
    max_h = max(f.shape[0] for f in clean_frames)
    max_w = max(f.shape[1] for f in clean_frames)
    print(f"  Max frame: {max_w}x{max_h}")

    unified = []
    for i, frame in enumerate(clean_frames):
        fh, fw = frame.shape[:2]
        pad_h = max_h - fh
        pad_w = max_w - fw
        top = pad_h // 2
        left = pad_w // 2

        canvas = np.zeros((max_h, max_w, 4), dtype=np.uint8)
        canvas[top:top+fh, left:left+fw] = frame
        unified.append(canvas)

    print(f"\n[5/5] Building sprite sheet...")
    sheet_w = max_w * len(unified)
    sheet_h = max_h
    sheet = np.zeros((sheet_h, sheet_w, 4), dtype=np.uint8)

    for i, frame in enumerate(unified):
        sheet[0:max_h, i*max_w:(i+1)*max_w] = frame

    result = Image.fromarray(sheet)
    result.save(DST)
    print(f"\n  [OK] Saved: {DST}")
    print(f"  Sprite sheet: {sheet_w}x{sheet_h}, {len(unified)} frames")
    print(f"  Frame size: {max_w}x{max_h}")

    # Save debug frames
    for i, frame in enumerate(unified):
        Image.fromarray(frame).save(os.path.join(DEBUG_DIR, f"frame_{i:02d}.png"))
    print(f"  Debug: {DEBUG_DIR}/frame_00~{len(unified)-1:02d}.png")

if __name__ == '__main__':
    process()
