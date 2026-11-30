#!/usr/bin/env python3
"""Finds a node in a `uiautomator dump` XML and prints the centre of its bounds ("x y").

Usage: uitap.py ui.xml --text "Get Started"      exact or substring text / content-desc match
       uitap.py ui.xml --class android.widget.EditText [--index 0]
Exit code 1 when nothing matches.
"""
import re
import sys
import xml.etree.ElementTree as ET


def centre(bounds: str):
    m = re.match(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", bounds or "")
    if not m:
        return None
    x1, y1, x2, y2 = (int(v) for v in m.groups())
    if x2 <= x1 or y2 <= y1:
        return None
    return (x1 + x2) // 2, (y1 + y2) // 2


def main(argv):
    if len(argv) < 3:
        print(__doc__, file=sys.stderr)
        return 2
    path, mode, value = argv[0], argv[1], argv[2]
    index = int(argv[argv.index("--index") + 1]) if "--index" in argv else 0
    try:
        root = ET.parse(path).getroot()
    except Exception as e:  # noqa: BLE001
        print(f"cannot parse {path}: {e}", file=sys.stderr)
        return 1
    exact, partial = [], []
    for node in root.iter("node"):
        if mode == "--text":
            text = node.get("text") or ""
            desc = node.get("content-desc") or ""
            if value == text or value == desc:
                exact.append(node)
            elif value.lower() in text.lower() or value.lower() in desc.lower():
                partial.append(node)
        elif mode == "--class" and node.get("class") == value:
            exact.append(node)
    # An exact match wins over a longer string that merely contains the words
    # ("Allow" must hit the button, not "Allow X to send you notifications?").
    hits = [h for h in exact + partial if centre(h.get("bounds"))]
    if len(hits) <= index:
        return 1
    x, y = centre(hits[index].get("bounds"))
    print(f"{x} {y}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
