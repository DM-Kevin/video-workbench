"""将两个本地 MP4 随机编号。用法：python3 blind_pair.py 甲.mp4 乙.mp4 新目录"""

import argparse
from pathlib import Path
import secrets
import subprocess
from tempfile import TemporaryDirectory


def pair(first, second, output):
    """仅换容器与文件名，不改变音画编码。只把看片目录交给评审，编号表留给主持人。"""
    clips = [first.resolve(strict=True), second.resolve(strict=True)]
    if clips[0].samefile(clips[1]):
        raise ValueError("需要两个不同的文件")
    if any(not p.is_file() or p.suffix.lower() != ".mp4" for p in clips):
        raise ValueError("请提供两个本机 MP4")
    # 先做好两份临时副本。若读片中断或目标目录已存在，不覆盖原件或前一轮结果。
    with TemporaryDirectory(dir=output.parent) as temp:
        stage = Path(temp)
        order = [0, 1] if secrets.randbelow(2) else [1, 0]
        for label, index in zip("AB", order):
            subprocess.run([
                "ffmpeg", "-nostdin", "-v", "error", "-xerror", "-n",
                "-protocol_whitelist", "file", "-f", "mov", "-i", str(clips[index]),
                "-map", "0:V:0", "-map", "0:a:0?", "-c", "copy",
                "-map_metadata", "-1", "-map_metadata:s", "-1", "-map_chapters", "-1",
                str(stage / (label + ".mp4")),
            ], check=True)
        output.mkdir()
        (output / "看片").mkdir()
        for label in "AB":
            (stage / (label + ".mp4")).rename(output / "看片" / (label + ".mp4"))
        (output / "揭晓.txt").write_text(
            "".join(f"{label} 对应输入 {index + 1}\n" for label, index in zip("AB", order)),
            encoding="utf-8",
        )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("first", type=Path)
    parser.add_argument("second", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    pair(args.first, args.second, args.output)
    print("仅用「看片」中的两版做对照。画内署名或语音仍可能透露来源，先检查再评审。")
