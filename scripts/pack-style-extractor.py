"""只打包可移植的技能文件。默认用户目录、临时帧图和待看片链接都不打包。"""
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo
from tempfile import TemporaryDirectory
import json
import os
import subprocess
import sys

root = Path(__file__).resolve().parents[1] / "skills" / "style-extractor"
files = ["SKILL.md", "agents/openai.yaml", "references/card.md",
         "scripts/library.mjs", "scripts/library.d.mts", "scripts/sample.mjs"]


def pack(target):
    # 在新目录中执行解压后的脚本。用空白测试库检查它不依赖仓库和工作台的 node_modules。
    with TemporaryDirectory() as test:
        scratch = Path(test)
        path = scratch / "skill.zip"
        with ZipFile(path, "w") as archive:
            # 使用项目根目录里的原始许可文件，避免独立技能包和仓库的授权内容不一致。
            for name in [*files, "LICENSE", "NOTICE"]:
                src = (root.parents[1] if name in ("LICENSE", "NOTICE") else root) / name
                if not src.is_file() or src.resolve() != src:
                    raise ValueError("缺少独立文件 " + name)
                info = ZipInfo("style-extractor/" + name)
                info.external_attr = 0o100644 << 16
                info.compress_type = ZIP_DEFLATED
                archive.writestr(info, src.read_bytes())
        with ZipFile(path) as archive:
            archive.extractall(scratch)
        env = dict(os.environ, JINGXU_STYLE_DIR=str(scratch / "private"))
        output = subprocess.check_output(["node", "scripts/library.mjs", "list"],
                                         env=env, cwd=scratch / "style-extractor")
        if json.loads(output) != {"cards": [], "pending": [], "warnings": []}:
            raise ValueError("空库检查异常")
        with target.open("xb") as copy:
            copy.write(path.read_bytes())
        print("独立风格技能已解压验证", target)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("用法 python3 scripts/pack-style-extractor.py 新包.zip")
    pack(Path(sys.argv[1]))
