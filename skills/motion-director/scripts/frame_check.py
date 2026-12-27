"""在最终导出的文件中寻找短暂闪回，输出值得回看的帧号。需 ffmpeg 与 NumPy。"""
import argparse
import json
from collections import deque
from pathlib import Path
import subprocess
import numpy as np


def candidates(frames, span=6, threshold=18.0):
    """仅在邻近画面恢复原状时报告。长镜头硬切、纯静止、单向淡出通常不会触发。"""
    if not 1 <= span <= 30 or threshold <= 0:
        raise ValueError("请指定 1 到 30 帧的检查窗口和正数阈值")
    history = deque(maxlen=span+1)
    count, hits = 0, []
    for idx, pic in enumerate(frames):
        count += 1
        # 画面分成 4×4 区，避免真人画面正常时，把下方字幕或插画的局部消失平均掉。
        h, w = pic.shape
        if h % 4 or w % 4:
            raise ValueError("预览宽高须能被 4 整除")
        now = pic.astype(np.float32).reshape(4, h//4, 4, w//4)
        def delta(a, b):
            return np.abs(a-b).mean(axis=(1, 3))
        if len(history) >= 2:
            back = delta(now, history[-1])
            if back.max() >= threshold:
                choices = []
                for n in range(1, len(history)):
                    before = history[-n-1]
                    # 同一区域需要先离开、再返回。以返回后和原来的残差扣除持续运动及相机平移。
                    score = np.minimum(delta(before, history[-n]), back) - delta(before, now)
                    y, x = np.unravel_index(score.argmax(), score.shape)
                    if score[y, x] >= threshold:
                        choices.append((float(score[y, x]), -n, int(y), int(x)))
                if choices:
                    peak, neg, y, x = max(choices)
                    hits.append(dict(start=idx+neg, end=idx-1, row=y+1, column=x+1, score=round(peak, 1)))
        history.append(now)
    if not count:
        raise ValueError("没有解码出画面")
    return dict(frames=count, candidates=hits)


def scan(file, span, threshold):
    # 只解码本地文件，禁用额外的网络协议。按帧读取以保持长片的缓冲区大小稳定。
    if not file.is_file():
        raise FileNotFoundError(file)
    cmd = ['ffmpeg', '-v', 'error', '-nostdin', '-protocol_whitelist', 'file',
           '-i', str(file.resolve()), '-map', '0:v:0', '-vf', 'scale=128:128,format=gray',
           '-fps_mode', 'passthrough', '-f', 'rawvideo', '-']
    with subprocess.Popen(cmd, stdout=subprocess.PIPE) as proc:
        def frames():
            while block := proc.stdout.read(128*128):
                yield np.frombuffer(block, np.uint8).reshape(128, 128)
        try:
            result = candidates(frames(), span, threshold)
        finally:
            proc.stdout.close()
        if proc.wait():
            raise RuntimeError('视频解码失败')
        return result


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("video", type=Path)
    p.add_argument("--span", type=int, default=6, help="最长闪回帧数")
    p.add_argument("--threshold", type=float, default=18, help="灰度差阈值，越小越敏感")
    args = p.parse_args()
    print(json.dumps(scan(args.video, args.span, args.threshold), ensure_ascii=False, indent=2))
