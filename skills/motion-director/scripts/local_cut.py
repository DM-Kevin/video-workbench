"""从有声 MP4 导出指定范围，或用等长新画面替换这一段并保留完整原声。
用法：python3 local_cut.py 底片.mp4 起点秒 终点秒 新输出.mp4 [--replace 新画面.mp4]
"""
import argparse
from fractions import Fraction
import json
import os
from pathlib import Path
import subprocess
import tempfile


def media(path):
    if path.suffix.lower() != '.mp4' or not path.is_file() or path.is_symlink():
        raise ValueError("请提供本地 MP4 普通文件")
    return ['-protocol_whitelist', 'file', '-f', 'mov', '-i', str(path.resolve())]


def probe(path):
    info = subprocess.check_output(['ffprobe', '-v', 'error', *media(path),
                                    '-show_streams', '-of', 'json'])
    streams = json.loads(info)['streams']
    videos = [s for s in streams if s['codec_type'] == 'video' and not s['disposition']['attached_pic']]
    if len(videos) != 1:
        raise ValueError("请使用只有一条画面轨的 MP4")
    v = videos[0]
    rate = Fraction(v['avg_frame_rate'])
    if rate <= 0 or rate != Fraction(v['r_frame_rate']) or abs(float(v['start_time'])) > .001:
        raise ValueError("时间戳不规则，请回原工程检查并按原时间线渲染")
    if any(item.get('rotation') for item in v.get('side_data_list', [])):
        raise ValueError("请先在原工程确认旋转方向并烘焙为正向底片")
    return (v['width'], v['height'], rate), int(v['nb_frames']), any(s['codec_type'] == 'audio' for s in streams)


def render(base, start, end, dest, replace=None):
    if dest.exists() or dest.suffix.lower() != '.mp4':
        raise ValueError("请指定全新的 MP4 文件")
    fmt, n, sound = probe(base)
    fps = fmt[2]
    a, b = round(Fraction(str(start))*fps), round(Fraction(str(end))*fps)
    if not sound or not 0 <= a < b <= n:
        raise ValueError("请核对底片的声音和裁剪区间")
    command = ['ffmpeg', '-nostdin', '-v', 'error', '-xerror', *media(base)]
    if replace:
        # 只让创作引擎重做受影响的帧。这里做最终封装和统一编码，避免跨 GOP 直接拼接造成花屏。
        fmt2, count, _ = probe(replace)
        if fmt != fmt2 or count != b-a:
            raise ValueError("替换片段需要保持底片分辨率、帧率及选区帧数，涉及变速或重剪时回原工程")
        command.extend(media(replace))
        parts = [(0, 0, a), (1, 0, count), (0, b, n)]
        cuts = [f'[{src}:V:0]trim=start_frame={lo}:end_frame={hi},setpts=PTS-STARTPTS,setsar=1'
                for src, lo, hi in parts if lo < hi]
        graph = ';'.join(f'{cut}[p{i}]' for i, cut in enumerate(cuts))
        graph += ';' + ''.join(f'[p{i}]' for i in range(len(cuts))) + f'concat=n={len(cuts)}:v=1:a=0[v]'
        command.extend(['-filter_complex', graph, '-map', '[v]', '-map', '0:a:0', '-c:a', 'copy'])
    else:
        # 预演只解码目标附近的数据，起止向最近的视频帧对齐。先算整数帧，避免连续两次浮点取整。
        command[4:4] = ['-ss', f'{float(a/fps):.9f}']
        command.extend(['-t', f'{float((b-a)/fps):.9f}', '-map', '0:V:0', '-map', '0:a:0',
                        '-c:a', 'aac', '-b:a', '192k'])
    dest.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=dest.parent) as tmp:
        out = Path(tmp)/'review.mp4'
        subprocess.run([*command, '-r', str(fps), '-c:v', 'libx264', '-preset', 'veryfast',
                        '-crf', '16', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out], check=True)
        output, length, audio = probe(out)
        if output != fmt or length != (n if replace else b-a) or not audio:
            raise ValueError("输出帧数、声音或画幅不符，未发布结果")
        os.link(out, dest)
    return {'firstFrame': a, 'endFrameExclusive': b, 'outputFrames': length, 'output': str(dest)}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('base', type=Path)
    parser.add_argument('start', type=Fraction)
    parser.add_argument('end', type=Fraction)
    parser.add_argument('dest', type=Path)
    parser.add_argument('--replace', type=Path)
    try:
        print(json.dumps(render(**vars(parser.parse_args())), ensure_ascii=False))
    except (OSError, KeyError, ValueError, ZeroDivisionError, subprocess.CalledProcessError) as error:
        parser.exit(1, f"局部返修失败：{error}\n")
