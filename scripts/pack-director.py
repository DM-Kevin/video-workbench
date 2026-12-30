"""从唯一的导演源码生成可移交的目录包，并验证解压后没有外部依赖路径。"""
from pathlib import Path
import json
import re
import sys
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED
from tempfile import TemporaryDirectory

source = Path(__file__).resolve().parents[1] / 'skills' / 'motion-director'


# 只有这些公开示例已确认可以随独立技能和跨设备创作包交付。不要扫描整个共享目录，
# 仓库中供大家查看的投稿与随独立包分发的精选集分开维护。个人收藏目录不在读取范围内。
examples = source.parents[1] / 'styles/shared'
public_cases = (
    'gap-to-cost', 'example-to-whole',
    'query-to-result', 'dots-regroup', 'rewrite-in-place', 'bars-in-sync',
    'branch-on-question', 'phrase-by-phrase', 'layers-apart', 'trace-and-reveal',
)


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
            # 单一来源放在项目的共享库中。打包时展开到技能自己的 references 目录，
            # 这样拿到 ZIP 的 Agent 无需安装工作台，也无需访问原仓库或个人收藏路径。
            entries = {p.relative_to(source.parent).as_posix(): p for p in files}
            # 独立下载和跨设备交接都会离开仓库，附上与该版本一致的许可及署名说明。
            for name in ('LICENSE', 'NOTICE'):
                notice = source.parents[1] / name
                if notice.resolve() != notice or not notice.is_file():
                    raise ValueError('缺少有效的授权文件 ' + name)
                entries[source.name + '/' + name] = notice
            for name in ['README.md', *(key + '.json' for key in public_cases)]:
                p = examples / name
                if p.resolve() != p or not p.is_file() or p.stat().st_size > 131072:
                    raise ValueError('无效的共享示例 ' + name)
                if name.endswith('.json'):
                    card = json.loads(p.read_text(encoding='utf-8'))
                    if card.get('id') != p.stem or not (card.get('source') or card.get('code')):
                        raise ValueError('公开示例缺少编号或出处 ' + name)
                entries['motion-director/references/shared/' + name] = p
            for path, p in sorted(entries.items()):
                entry = ZipInfo(path)
                entry.compress_type = ZIP_DEFLATED
                entry.external_attr = 0o100644 << 16
                z.writestr(entry, p.read_bytes())
        with ZipFile(archive) as z:
            z.extractall(tmp)
        check(Path(tmp) / source.name)
        with target.open('xb') as new:
            new.write(archive.read_bytes())
        print(len(entries), '个文件，解压与引用核对通过', target)


if __name__ == '__main__':
    if len(sys.argv) != 2:
        raise SystemExit('用法 python3 scripts/pack-director.py 新包.zip')
    pack(Path(sys.argv[1]))
