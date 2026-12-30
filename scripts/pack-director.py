"""从唯一的导演源码生成可移交的目录包，并验证解压后没有外部依赖路径。"""
from pathlib import Path
import json
import re
import sys
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED
from tempfile import TemporaryDirectory

source = Path(__file__).resolve().parents[1] / 'skills' / 'motion-director'


def check(root):
    # 整包复制到异机后所有本地链接仍须可用，不能沿软链接回到开发目录。
    root = root.resolve()
    main = (root / 'SKILL.md').read_text(encoding='utf-8')
    if not main.startswith('---\nname: motion-director\ndescription: ') or '\n---\n' not in main:
        raise ValueError('技能名或说明缺失')
    for path in root.rglob('*'):
        if path.is_symlink():
            raise ValueError('包内不允许软链接 ' + str(path))
        if path.suffix not in ('.md', '.py', '.mjs', '.yaml', '.json'):
            continue
        text = path.read_text(encoding='utf-8')
        if re.search(r'(?i)workbench|镜序|/Users/|/private/tmp/|/home/|[A-Za-z]:\\\\', text):
            raise ValueError('检测到宿主路径或项目协议 ' + str(path))
        if path.suffix == '.md':
            for target in re.findall(r'\]\(([^)]+)\)', text):
                if target.startswith(('https://', 'http://', '#')):
                    continue
                ref = (path.parent / target.split('#')[0]).resolve()
                if root not in ref.parents or not ref.is_file():
                    raise ValueError('包内链接无效 ' + str(ref))
    sounds = root / 'assets/sounds'
    manifest = json.loads((sounds/'manifest.json').read_text(encoding='utf-8'))
    for hit in manifest['sfx']:
        audio = (sounds/hit['assetPath']).resolve()
        if sounds not in audio.parents or not audio.is_file():
            raise ValueError('音效不完整 ' + str(audio))


def pack(target):
    check(source)
    # 只收录源代码、参考文档、界面描述与声明中的许可短音，不携带缓存、示例工程或用户素材。
    files = [source / 'SKILL.md', source / 'agents/openai.yaml', source / 'assets/sounds/manifest.json']
    files += list((source/'references').glob('*.md'))
    files.append(source/'references/styles.json')
    for directory in ('tests', 'scripts'):
        files += [p for p in (source/directory).iterdir() if p.suffix in ('.py', '.mjs')]
    files += [source/'assets/sounds'/hit['assetPath'] for hit in json.loads(files[2].read_text(encoding='utf-8'))['sfx']]
    with TemporaryDirectory() as tmp:
        archive = Path(tmp)/'director.zip'
        with ZipFile(archive, 'w') as z:
            for p in sorted(files):
                entry = ZipInfo(p.relative_to(source.parent).as_posix())
                entry.compress_type = ZIP_DEFLATED
                entry.external_attr = 0o100644 << 16
                z.writestr(entry, p.read_bytes())
        with ZipFile(archive) as z:
            z.extractall(tmp)
        check(Path(tmp) / source.name)
        with target.open('xb') as new:
            new.write(archive.read_bytes())
        print(len(files), '个文件，解压与引用核对通过', target)


if __name__ == '__main__':
    if len(sys.argv) != 2:
        raise SystemExit('用法 python3 scripts/pack-director.py 新包.zip')
    pack(Path(sys.argv[1]))
