#!/usr/bin/env python3
"""比较同一条锁剪人声与编码成片的音频时差。按用户选择的语句读取短窗口，绝不修改媒体。"""
import argparse
import json
import math
from pathlib import Path
import subprocess
import sys

import numpy as np

RATE = 8000


def read_clip(path, start, window):
    # 限定本机输入。两个文件按相同时间基解码，避免立体声与单声道的振幅差形成误判。
    if not path.is_file():
        raise ValueError(f"找不到媒体 {path}")
    cmd = ["ffmpeg", "-v", "error", "-protocol_whitelist", "file,pipe", "-ss",
           str(start), "-i", str(path.resolve()), "-t", str(window), "-map", "0:a:0",
           "-f", "f32le", "-ar", str(RATE), "-ac", "1", "pipe:1"]
    result = subprocess.run(cmd, capture_output=True)
    if result.returncode:
        raise ValueError(f"不能读取音轨 {path.name}，请检查音频流和格式")
    return np.frombuffer(result.stdout, dtype="<f4").astype(np.float64)


def compare(raw, final, radius):
    # 音量整体变化不应影响时间判断。逐窗归一化互相关，并用前缀和求滑动能量。
    size = len(raw)
    if size < RATE // 3 or len(final) < size + radius * 2:
        return {"status": "区间不完整", "offsetMs": None}
    ref = raw - raw.mean()
    energy = np.linalg.norm(ref)
    if energy < 1e-5 * math.sqrt(size):
        return {"status": "参考段接近静音", "offsetMs": None}
    mixed = final[:size + radius * 2]
    sums = np.cumsum(np.concatenate(([0.0], mixed)))
    powers = np.cumsum(np.concatenate(([0.0], mixed * mixed)))
    local = powers[size:] - powers[:-size] - (sums[size:] - sums[:-size]) ** 2 / size
    score = np.correlate(mixed, ref, mode="valid") / (energy * np.sqrt(np.maximum(local, 1e-12)))
    best = int(np.argmax(score))
    peak = float(score[best])
    # 周期声常有若干几乎一样的候选，无法可靠地给出位移。排除主峰附近 5 毫秒。
    rest = score.copy()
    rest[max(0, best - RATE // 200): best + RATE // 200 + 1] = -1
    ambiguous = peak < .45 or peak - float(np.max(rest)) < .025 or best in (0, 2 * radius)
    return {"status": "请试听确认" if ambiguous else "可比较",
            "offsetMs": None if ambiguous else round((best - radius) * 1000 / RATE, 3),
            "correlation": round(peak, 4)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("locked", type=Path, help="锁剪后的原声视频或音频")
    parser.add_argument("export", type=Path, help="有声成片")
    parser.add_argument("--at", type=float, nargs="+", required=True, help="选句的起点秒数，前后各留 0.16 秒")
    parser.add_argument("--window", type=float, default=1.2, help="每处比较时长，0.4 到 4 秒")
    args = parser.parse_args()
    if not .4 <= args.window <= 4 or any(not math.isfinite(x) or x < .16 for x in args.at):
        parser.error("起点须至少为 0.16 秒，比较窗口须为 0.4 到 4 秒")
    out = []
    for at in args.at:
        ref = read_clip(args.locked, at, args.window)
        final = read_clip(args.export, at - .16, args.window + .32)
        result = compare(ref, final, round(.16 * RATE))
        out.append({"startSec": at, **result})
    print(json.dumps(out, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError) as exc:
        sys.exit(str(exc))
