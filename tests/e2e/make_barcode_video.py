"""Render an EAN-13 barcode and turn it into a short .y4m clip for Chrome's fake camera.

Usage: python3 make_barcode_video.py 5901234123457 /tmp/out.y4m
"""
import subprocess
import sys
import tempfile

from PIL import Image, ImageDraw

L = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"]
G = ["0100111", "0110011", "0011011", "0100001", "0011101", "0111001", "0000101", "0010001", "0001001", "0010111"]
R = ["1110010", "1100110", "1101100", "1000010", "1011100", "1001110", "1010000", "1000100", "1001000", "1110100"]
PARITY = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"]


def modules(code):
    digits = [int(c) for c in code]
    assert len(digits) == 13
    check = (10 - sum(d * (3 if i % 2 else 1) for i, d in enumerate(digits[:12])) % 10) % 10
    assert check == digits[12], "bad EAN-13 check digit"
    out = "101"
    for digit, parity in zip(digits[1:7], PARITY[digits[0]]):
        out += (L if parity == "L" else G)[digit]
    out += "01010"
    for digit in digits[7:]:
        out += R[digit]
    return out + "101"


def main(code, out_path, width=640, height=480, module=4):
    bars = modules(code)
    image = Image.new("RGB", (width, height), "white")
    draw = ImageDraw.Draw(image)
    left = (width - len(bars) * module) // 2
    top, bottom = height // 2 - 110, height // 2 + 110
    for i, bit in enumerate(bars):
        if bit == "1":
            draw.rectangle([left + i * module, top, left + (i + 1) * module - 1, bottom], fill="black")
    with tempfile.NamedTemporaryFile(suffix=".png") as png:
        image.save(png.name)
        subprocess.run(
            ["ffmpeg", "-y", "-loglevel", "error", "-loop", "1", "-i", png.name, "-t", "1", "-r", "10",
             "-pix_fmt", "yuv420p", out_path],
            check=True,
        )


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
