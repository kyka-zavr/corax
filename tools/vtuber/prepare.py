"""
Prepare a clean, transparent front view from a flat-background reference.

Flood fill from the image border removes only the connected background, so pale
skin inside the character silhouette is not erased. Then crop to content.

Usage:
  py prepare.py --dir C:\\C-Projects\\Lenore\\references\\first
  py prepare.py --input C:\\path\\front.png --out C:\\path\\out
"""

import argparse
import sys
from collections import deque
from pathlib import Path

from PIL import Image, ImageFilter, ImageOps

FRONT_NAMES = ("font.png", "front.png", "front.jpg", "front.jpeg")


def find_front(directory: Path) -> Path:
    for name in FRONT_NAMES:
        candidate = directory / name
        if candidate.exists():
            return candidate

    images = [
        p
        for p in directory.iterdir()
        if p.suffix.lower() in {".png", ".jpg", ".jpeg", ".webp"}
    ]
    if not images:
        raise SystemExit(f"no images in {directory}")
    return max(images, key=lambda p: p.stat().st_size)


def background_color(image: Image.Image):
    width, height = image.size
    corners = [
        image.getpixel((0, 0)),
        image.getpixel((width - 1, 0)),
        image.getpixel((0, height - 1)),
        image.getpixel((width - 1, height - 1)),
    ]
    # Most common corner is a safer background estimate than an average.
    return max(set(corners), key=corners.count)


def remove_background(image: Image.Image, tolerance: float = 26.0) -> Image.Image:
    image = image.convert("RGBA")
    width, height = image.size
    pixels = image.load()
    background = background_color(image)[:3]

    def distance(pixel) -> float:
        dr = pixel[0] - background[0]
        dg = pixel[1] - background[1]
        db = pixel[2] - background[2]
        return (dr * dr + dg * dg + db * db) ** 0.5

    visited = bytearray(width * height)
    queue = deque()

    def push(x: int, y: int):
        index = y * width + x
        if visited[index]:
            return
        visited[index] = 1
        if distance(pixels[x, y]) <= tolerance:
            queue.append((x, y))

    for x in range(width):
        push(x, 0)
        push(x, height - 1)
    for y in range(height):
        push(0, y)
        push(width - 1, y)

    while queue:
        x, y = queue.popleft()
        pixels[x, y] = (pixels[x, y][0], pixels[x, y][1], pixels[x, y][2], 0)

        if x > 0:
            push(x - 1, y)
        if x + 1 < width:
            push(x + 1, y)
        if y > 0:
            push(x, y - 1)
        if y + 1 < height:
            push(x, y + 1)

    return image


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--dir", type=Path)
    parser.add_argument("--input", type=Path)
    parser.add_argument("--out", type=Path)
    args = parser.parse_args()

    if args.input:
        source = args.input
        output = args.out or source.parent / "work"
    elif args.dir:
        source = find_front(args.dir)
        output = args.out or (args.dir.parent.parent / "work" / args.dir.name)
    else:
        raise SystemExit("pass --dir or --input")

    output.mkdir(parents=True, exist_ok=True)

    image = Image.open(source)
    image = remove_background(image)

    # Soften the cut edge a little; keeps anti-aliased outlines from looking like stickers.
    alpha = image.getchannel("A").filter(ImageFilter.GaussianBlur(0.6))
    image.putalpha(alpha)

    bbox = image.getbbox()
    if not bbox:
        raise SystemExit("nothing left after background removal")

    image = image.crop(bbox)
    image = ImageOps.expand(image, border=12, fill=(0, 0, 0, 0))

    clean_path = output / "front_clean.png"
    mask_path = output / "front_mask.png"
    image.save(clean_path)

    mask = image.getchannel("A").point(lambda value: 255 if value > 8 else 0)
    mask.save(mask_path)

    print(f"source: {source}")
    print(f"clean:  {clean_path} {image.size[0]}x{image.size[1]}")
    print(f"mask:   {mask_path}")


if __name__ == "__main__":
    try:
        main()
    except Exception as error:  # noqa: BLE001
        print(f"error: {error}", file=sys.stderr)
        raise
