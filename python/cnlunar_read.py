#!/usr/bin/env python3
"""Cross-platform independent traditional almanac wrapper (cnlunar 0.2.5). No disk writes."""
import datetime
import json
import os
import sys
from pathlib import Path

# Support optional local vendor paths (e.g. NAS offline wheel unpack) before system site-packages
_SCRIPT_DIR = Path(__file__).resolve().parent
_CANDIDATE_VENDOR_DIRS = [
    os.environ.get("TAIWAN_FORTUNE_CNLUNAR_PATH", ""),
    str(_SCRIPT_DIR / "cnlunar-0.2.5"),
    str(_SCRIPT_DIR.parent / "independent" / "cnlunar-0.2.5"),
]
for _p in _CANDIDATE_VENDOR_DIRS:
    if _p and os.path.isdir(_p) and _p not in sys.path:
        sys.path.insert(0, _p)

import cnlunar  # noqa: E402


def make(date_obj: datetime.date) -> dict:
    o = cnlunar.Lunar(
        datetime.datetime(date_obj.year, date_obj.month, date_obj.day, 12, 0),
        godType="8char",
    )
    good = list(o.goodThing or [])
    bad = list(o.badThing or [])
    goodg = list(o.goodGodName or [])
    badg = list(o.badGodName or [])
    return {
        "date": str(date_obj),
        "yearGz": o.year8Char,
        "monthGz": o.month8Char,
        "dayGz": o.day8Char,
        "yi": good,
        "ji": bad,
        "gods": goodg,
        "sha": badg,
        "grade": str(o.todayLevelName),
        "zodiacClash": str(o.chineseZodiacClash),
        "weddingYi": ("嫁娶" in good),
        "weddingJi": ("嫁娶" in bad),
        "marriageYi": ("结婚姻" in good or "結婚姻" in good),
        "marriageJi": ("结婚姻" in bad or "結婚姻" in bad),
    }


def main(args: list[str]) -> None:
    if len(args) == 1 and args[0] == "version":
        print(json.dumps({"engine": "cnlunar", "version": getattr(cnlunar, "__version__", "0.2.5")}, ensure_ascii=False))
        return
    if len(args) == 2 and args[0] == "day":
        print(
            json.dumps(
                {"engine": "cnlunar", "version": getattr(cnlunar, "__version__", "0.2.5"), "day": make(datetime.date.fromisoformat(args[1]))},
                ensure_ascii=False,
            )
        )
        return
    if len(args) == 3 and args[0] == "range":
        a = datetime.date.fromisoformat(args[1])
        b = datetime.date.fromisoformat(args[2])
        n = (b - a).days + 1
        if n < 1 or n > 366:
            raise ValueError("1..366 day range only")
        days = [make(a + datetime.timedelta(days=i)) for i in range(n)]
        print(
            json.dumps(
                {"engine": "cnlunar", "version": getattr(cnlunar, "__version__", "0.2.5"), "days": days},
                ensure_ascii=False,
            )
        )
        return
    raise ValueError("Usage: cnlunar_read.py version | day YYYY-MM-DD | range START END")


if __name__ == "__main__":
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    try:
        main(sys.argv[1:])
    except Exception as e:
        print(f"ERROR: {type(e).__name__}: {e}", file=sys.stderr)
        sys.exit(1)
