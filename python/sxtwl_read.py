#!/usr/bin/env python3
"""Cross-platform independent sxtwl (Shou Xing) astronomical calendar reference. JSON, no disk writes."""
import datetime
import json
import os
import sys
from pathlib import Path

_SCRIPT_DIR = Path(__file__).resolve().parent
_CANDIDATE_VENDOR_DIRS = [
    os.environ.get("TAIWAN_FORTUNE_SXTWL_PATH", ""),
    str(_SCRIPT_DIR / "sxtwl-2.0.7"),
    str(_SCRIPT_DIR.parent / "independent" / "sxtwl-2.0.7"),
]
for _p in _CANDIDATE_VENDOR_DIRS:
    if _p and os.path.isdir(_p) and _p not in sys.path:
        sys.path.insert(0, _p)

import sxtwl  # noqa: E402

GAN = "甲乙丙丁戊己庚辛壬癸"
ZHI = "子丑寅卯辰巳午未申酉戌亥"
JIEQI = "冬至 小寒 大寒 立春 雨水 驚蟄 春分 清明 穀雨 立夏 小滿 芒種 夏至 小暑 大暑 立秋 處暑 白露 秋分 寒露 霜降 立冬 小雪 大雪".split()


def gz(x) -> str:
    return GAN[x.tg] + ZHI[x.dz]


def day_at(ymd: datetime.date) -> dict:
    d = sxtwl.fromSolar(ymd.year, ymd.month, ymd.day)
    return {
        "date": ymd.isoformat(),
        "year": gz(d.getYearGZ(False)),
        "month": gz(d.getMonthGZ()),
        "day": gz(d.getDayGZ()),
        "lunarYear": d.getLunarYear(),
        "lunarMonth": d.getLunarMonth(),
        "lunarDay": d.getLunarDay(),
        "isLeap": d.isLunarLeap(),
        "termToday": JIEQI[d.getJieQi()] if d.hasJieQi() else None,
    }


def get_terms(year: int) -> list[dict]:
    out = []
    for x in sxtwl.getJieQiByYear(year):
        jd = sxtwl.JD2DD(x.jd)
        out.append(
            {
                "name": JIEQI[x.jqIndex],
                "index": x.jqIndex,
                "year": jd.Y,
                "month": jd.M,
                "day": jd.D,
                "hour": int(jd.h),
                "minute": int(jd.m),
                "second": round(jd.s, 3),
                "local": f"{jd.Y:04d}-{jd.M:02d}-{jd.D:02d}T{int(jd.h):02d}:{int(jd.m):02d}:{int(jd.s):02d}",
                "jd": x.jd,
            }
        )
    return out


def main(args: list[str]) -> None:
    if len(args) < 1:
        raise ValueError("Modes: version | day YYYY-MM-DD | range START END | terms YEAR | birth YYYY-MM-DD HH")
    mode = args[0]
    if mode == "version":
        out = {"engine": "sxtwl", "version": "2.0.7"}
    elif mode == "day" and len(args) == 2:
        out = {
            "engine": "sxtwl",
            "version": "2.0.7",
            "source": "independent C++ Shou Xing calendar",
            "data": day_at(datetime.date.fromisoformat(args[1])),
        }
    elif mode == "range" and len(args) == 3:
        a = datetime.date.fromisoformat(args[1])
        b = datetime.date.fromisoformat(args[2])
        diff = (b - a).days + 1
        if diff < 1 or diff > 730:
            raise ValueError("range out of bounds (1..730 days)")
        out = {
            "engine": "sxtwl",
            "version": "2.0.7",
            "data": [day_at(a + datetime.timedelta(days=i)) for i in range(diff)],
        }
    elif mode == "terms" and len(args) == 2:
        yr = int(args[1])
        out = {"engine": "sxtwl", "version": "2.0.7", "year": yr, "terms": get_terms(yr)}
    elif mode == "birth" and len(args) == 3:
        d = datetime.date.fromisoformat(args[1])
        h = int(args[2])
        if h < 0 or h > 23:
            raise ValueError("hour 0..23")
        x = sxtwl.fromSolar(d.year, d.month, d.day)
        out = {
            "engine": "sxtwl",
            "version": "2.0.7",
            "date": str(d),
            "hour": h,
            "year": gz(x.getYearGZ(False)),
            "month": gz(x.getMonthGZ()),
            "day": gz(x.getDayGZ()),
            "hourGz": gz(x.getHourGZ(h)),
        }
    else:
        raise ValueError("Invalid arguments")
    print(json.dumps(out, ensure_ascii=False))


if __name__ == "__main__":
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    try:
        main(sys.argv[1:])
    except Exception as e:
        print(str(e), file=sys.stderr)
        sys.exit(2)
