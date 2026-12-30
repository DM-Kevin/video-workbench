#!/usr/bin/env python3
"""本地短片混音。用法：python3 mix.py <版本目录> <无声视频.mp4> <全新成片.mp4>。
依赖 Python 3、NumPy、ffmpeg、ffprobe。仅访问显式指定的项目和随包音效，原片与素材只读。
"""

import json
import math
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
from fractions import Fraction

import numpy as np

RATE = 48000
TARGET = -16.0
RAW = ['-f', 'f32le', '-ar', str(RATE), '-ac', '2', '-i', 'pipe:0']


def child(root, rel):
    # 配置来自项目，只允许读取指定素材目录内部的文件。不能让清单指向外部路径。
    if root.is_symlink():
        raise ValueError("请使用实际素材目录")
    root = root.resolve()
    path = (root / rel).resolve()
    if not path.is_file() or root not in path.parents or Path(rel).is_absolute():
        raise ValueError(f'找不到目录内的素材：{rel}')
    return path


def effects_root(public):
    # 只有请求音效时才选择素材库。项目自带清单就完整采用，不混入同名的随包音效。
    # 若用户清单损坏或越界，明确报错，不能在交付时悄悄替换导演挑选的声音。
    local = public / 'sounds'
    if local.is_symlink():
        raise ValueError('public/sounds 不能是链接')
    manifest = local / 'manifest.json'
    if manifest.exists() or manifest.is_symlink():
        return local
    # 按脚本自身的位置定位，保持跨目录、只读安装和多项目并行时使用相同的短音资源。
    return Path(__file__).resolve().parents[1] / 'assets' / 'sounds'


def run(cmd, data=None):
    if cmd[0] in ('ffmpeg', 'ffprobe'):
        # 不允许音频清单借播放列表向远端发起连接。
        cmd = [cmd[0], '-protocol_whitelist', 'file,pipe', *cmd[1:]]
    p = subprocess.run([str(x) for x in cmd], input=data, capture_output=True)
    if p.returncode:
        raise ValueError(p.stderr.decode(errors='replace')[-1200:])
    return p


def number(v):
    if type(v) not in (int, float) or not math.isfinite(v):
        raise ValueError('秒数和分贝值必须为有限数字')
    return float(v)


def samples(file):
    # 依据视频流的整数时间戳换算音频样本数，避免浮点秒数被逐段取整。
    probe = run(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries',
                 'stream=duration_ts,time_base,duration', '-of', 'json', file])
    streams = json.loads(probe.stdout).get('streams', [])
    if not streams:
        raise ValueError(f'缺少视频流，请检查画面文件：{file}')
    stream = streams[0]
    duration = (int(stream['duration_ts']) * Fraction(stream['time_base'])
                if 'duration_ts' in stream else Fraction(stream['duration']))
    return round(duration * RATE)


def audio(file, n=None):
    # 所有音轨先解码为相同格式，单声道在 LUFS 检测前已扩展为立体声。
    trim = ['-af', f'aresample={RATE},apad,atrim=end_sample={n}'] if n else []
    pcm = run(['ffmpeg', '-v', 'error', '-i', file, '-map', '0:a:0', *trim,
               '-ar', RATE, '-ac', 2, '-f', 'f32le', '-']).stdout
    a = np.frombuffer(pcm, dtype='<f4').reshape(-1, 2)
    if not len(a) or not np.isfinite(a).all() or (n and len(a) != n):
        raise ValueError(f'音轨无效或解码长度异常：{file}')
    return a


def meter(a, only_peak=False):
    # 仅取 loudnorm 的输入测量结果。提示音可远短于 400 ms，不能据其综合响度定增益。
    p = run(['ffmpeg', '-hide_banner', '-nostats', *RAW, '-af',
             'loudnorm=I=-16:TP=-1:LRA=11:print_format=json', '-f', 'null', '-'], a.tobytes())
    result = json.loads(re.search(rb'\{\s*"input_i".*?\}', p.stderr, re.S).group())
    i, tp = float(result['input_i']), float(result['input_tp'])
    if not math.isfinite(tp) or (not only_peak and not math.isfinite(i)):
        raise ValueError('音频为静音或有效时长不足，无法测量响度')
    return tp if only_peak else (i, tp)


def gain(db):
    return 10 ** (db / 20)


def bed(track, points, n):
    # 包络按 dB 与秒线性插值，首尾点外维持端值。-80 代表真正静音。
    points = [(number(t), number(db)) for t, db in points]
    if not points or any(t < 0 or not -80 <= db <= 0 for t, db in points):
        raise ValueError('使用音乐时 bed 需要非负秒数及 -80 到 0 的相对分贝值')
    times, dbs = zip(*points)
    if any(a >= b for a, b in zip(times, times[1:])):
        raise ValueError('bed 的时间须严格递增')
    # 短音乐在接缝处等功率交叉淡化，避免拼接突变。末端额外留 40 ms 去除硬截断。
    if len(track) < n:
        k = min(round(0.06 * RATE), len(track) // 4)
        ramp = np.linspace(0, np.pi / 2, k, dtype=np.float32)[:, None]
        seam = track[-k:] * np.cos(ramp) + track[:k] * np.sin(ramp)
        loop = np.concatenate((seam, track[k:-k]))
        times_needed = math.ceil((n - len(track) + k) / len(loop))
        track = np.concatenate((track[:-k], np.tile(loop, (times_needed, 1))))
    db = np.interp(np.arange(n) / RATE, times, dbs)
    curve = np.where(db <= -80, 0, gain(db)).astype(np.float32)
    k = min(n, round(0.04 * RATE))
    curve[-k:] *= np.linspace(1, 0, k)
    return track[:n] * curve[:, None]


def prepare_voice(pcm, reduction):
    # 在混音前对独立的口播轨轻度降噪。连续样本经过滤镜有延迟，给结尾补静音再裁去延迟，
    # 使用 FFmpeg 的时间戳以外还要核对实际波形，不用对齐不明的输出替换原话。
    if not 0 <= reduction <= 12:
        raise ValueError("denoiseDB 可选 0 至 12，0 表示不处理")
    if not reduction:
        return pcm
    # afftdn 每个分析窗为 25 ms，使用脉冲实测本机版本的固定延迟，补偿后保持样本数。
    def process(a):
        data = run(['ffmpeg', '-v', 'error', *RAW, '-af', f'afftdn=nr={max(.01,reduction)}:nf=-45',
                    '-f', 'f32le', '-'], np.pad(a.astype('<f4'), ((0, RATE // 8), (0, 0))).tobytes())
        return np.frombuffer(data.stdout, dtype='<f4').reshape(-1, 2)
    impulse = np.zeros((RATE // 4, 2), np.float32)
    impulse[RATE // 10] = .5
    delay = int(np.argmax(np.abs(process(impulse)[:, 0]))) - RATE // 10
    if not 0 <= delay < RATE // 8:
        raise ValueError("降噪延迟异常，请使用原始口播轨")
    return process(pcm)[delay:delay+len(pcm)]


def duck_curve(voice, depth):
    # 只看口播，避免提示音触发避让。20 ms 分窗，快速压低、慢速回升，短停顿不会抽动。
    if not 0 <= depth <= 24:
        raise ValueError("duckDB 可选 0 至 24，0 表示不避让")
    hop = RATE // 50
    frames = np.pad(voice, ((0, -len(voice) % hop), (0, 0))).reshape(-1, hop, 2)
    rms = np.sqrt(np.mean(frames**2, axis=(1, 2)))
    db = 20*np.log10(np.maximum(rms, 1e-7))
    threshold = max(-56, float(np.percentile(db, 95))-22)
    envelope, value = [], 0.0
    for target in np.clip((db-threshold)/9, 0, 1):
        value += (target-value) * (.8 if target > value else .055)
        envelope.append(value)
    level = np.interp(np.arange(len(voice)), np.arange(len(envelope))*hop, envelope)
    return gain(-depth*level).astype(np.float32)[:, None]


def mix(folder, n):
    cfg = json.loads(child(folder, 'audio.json').read_text(encoding='utf-8'))
    if not isinstance(cfg, dict) or not isinstance(cfg.get('hits', []), list):
        raise ValueError('audio.json 须为对象，hits 须为数组')
    cfg.setdefault('music', None)
    public = folder / 'public'
    # 只用于原声与画面起点相同的独立试剪。多次抽切应先导出声画同步的粗剪。
    if public.is_symlink():
        raise ValueError('public 不能是链接')
    source = child(public, 'source.mp4')
    if abs(samples(source) - n) > RATE * 0.05:
        raise ValueError('主干与画面相差超过 50 毫秒，请核对粗剪和帧率')
    reduction = number(cfg.get('denoiseDB', 0))
    voice = prepare_voice(audio(source, n), reduction)
    voice_i, voice_tp = meter(voice)
    out = voice.copy()
    report = {'voiceLUFS': voice_i, 'voiceTP': voice_tp, 'music': cfg['music'], 'hits': []}
    if reduction:
        report['denoiseDB'] = reduction
    if cfg['music'] is not None:
        if not isinstance(cfg['music'], str) or not re.fullmatch(r'[\w -]+', cfg['music']):
            raise ValueError('music 请填 public 下不含扩展名的 WAV 文件名或 null')
        music = audio(child(public, cfg['music'] + '.wav'))
        music_i, _ = meter(music)
        # 只做一次全曲响度匹配，之后仅按导演指定的包络调整，不追随每个字忽大忽小。
        report['musicLUFS'] = music_i
        report['musicLooped'] = len(music) < n
        background = bed(music, cfg['bed'], n) * gain(voice_i - music_i)
        depth = number(cfg.get('duckDB', 0))
        if depth:
            background *= duck_curve(voice, depth)
            report['duckDB'] = depth
        out += background

    if not cfg.get('hits'):
        return out, report
    assets = effects_root(public)
    manifest = json.loads(child(assets, 'manifest.json').read_text(encoding='utf-8'))
    if not isinstance(manifest, dict) or not isinstance(manifest.get('sfx'), list):
        raise ValueError('音效清单须包含 sfx 数组')
    bank = {}
    for item in manifest['sfx']:
        key = item['id']
        if not isinstance(key, str) or not key or key in bank:
            raise ValueError(f'音效 id 为空或重复：{key}')
        bank[key] = item
    cache = {}
    for hit in cfg.get('hits', []):
        key, at, db = hit['id'], number(hit['at']), number(hit['db'])
        if key not in bank or not 0 <= at < n / RATE or not -80 <= db <= 0:
            raise ValueError(f'未知音效或落点、相对分贝越界：{hit}')
        item = bank[key]
        if key not in cache:
            clip = audio(child(assets, item['assetPath']))
            cache[key] = clip, meter(clip, only_peak=True)
        clip, peak = cache[key]
        # at 指声音的听觉落点。先减清单标定的预滚，再裁去片头前的部分，保留原命中时刻。
        offset = number(item['hitOffsetMs'])
        if not 0 <= offset < len(clip) * 1000 / RATE:
            raise ValueError(f'音效 {key} 的 hitOffsetMs 必须落在音源内')
        start = round(at * RATE) - round(offset * RATE / 1000)
        lo, hi = max(0, start), min(n, start + len(clip))
        if hi <= lo:
            raise ValueError(f'音效在片内没有可用样本：{hit}')
        if db > -80:
            out[lo:hi] += clip[lo-start:hi-start] * gain(voice_tp + db - peak)
        report['hits'].append({**hit, 'startSample': lo, 'trimSamples': lo-start})
    return out, report


def export(a, video, dest, report):
    # 全片恒定增益保留各轨的相对动态。四倍采样前瞻限幅，延迟补偿后再准确裁到视频长度。
    # AAC 编码有可能改变真峰值，每次都重新解码检测，必要时收紧限幅并微调综合响度。
    mix_i, _ = meter(a)
    delta, ceiling = TARGET - mix_i, -1.8
    with tempfile.TemporaryDirectory(prefix='mix-', dir=dest.parent) as td:
        for attempt in range(4):
            movie = Path(td) / f'pass-{attempt}.mp4'
            af = (f'volume={delta:.6f}dB,aresample=192000,'
                  f'alimiter=limit={gain(ceiling):.8f}:attack=5:release=75:level=0:latency=1,'
                  f'aresample={RATE},apad,atrim=end_sample={len(a)}')
            run(['ffmpeg', '-v', 'error', '-i', video, *RAW, '-map', '0:v:0', '-map', '1:a:0',
                 '-c:v', 'copy', '-af', af, '-c:a', 'aac', '-b:a', '256k', '-ar', RATE,
                 '-ac', 2, '-movflags', '+faststart', movie], a.tobytes())
            i, tp = meter(audio(movie))
            if tp <= -1.0 and abs(i - TARGET) <= 0.45:
                # 同卷原子建立新文件，不覆盖既有成片。临时目录退出时只清除本次中间文件。
                os.link(movie, dest)
                report.update(output=str(dest), duration=len(a) / RATE, lufs=i, dBTP=tp,
                              passes=attempt + 1, gainDB=round(delta, 3))
                return
            delta += TARGET - i
            if tp > -1:
                ceiling -= tp + 1.35
    raise ValueError(f'编码后未达响度或真峰值要求：{i} LUFS，{tp} dBTP，未写成片')


def main(folder, video, dest):
    if dest.suffix.lower() != '.mp4' or dest.exists():
        raise ValueError('请指定一个尚不存在的 .mp4 输出文件')
    out, report = mix(folder, samples(video))
    dest.parent.mkdir(parents=True, exist_ok=True)
    export(out, video, dest, report)
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    if len(sys.argv) != 4:
        sys.exit(__doc__)
    try:
        main(*(Path(x).absolute() for x in sys.argv[1:]))
    except (OSError, ValueError, KeyError, TypeError, IndexError) as e:
        sys.exit(f'混音失败：{e}')
