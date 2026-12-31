"""按需查询公开方法。仅使用 Python 标准库，不依赖宿主项目、账号或个人收藏。"""
import argparse
import base64
from concurrent.futures import ThreadPoolExecutor
import hashlib
from http.client import HTTPException
import json
import os
from pathlib import Path
import re
import tempfile
from urllib.request import build_opener, HTTPRedirectHandler, Request

# 固定公共仓库的数字编号。即使仓库改名，也不需要客户端跟随跳转或执行远端脚本。
API = "https://api.github.com/repositories/1513769856"
INDEX = "/contents/styles/shared?ref=main"
BUNDLED = Path(__file__).resolve().parents[1] / "references" / "shared"
CACHE = Path.home() / ".cache" / "motion-director" / "public-1513769856-v1.json"
LIMIT = 128 * 1024
MAX_TOTAL = 16 * 1024 * 1024
SLUG = re.compile(r"[a-z][a-z0-9-]{0,54}")
ERRORS = (OSError, HTTPException, ValueError, RecursionError)


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def request(path, limit):
    # 请求只含固定目录或经校验的公开对象编号。所有搜索、筛选都在本机完成。
    req = Request(API + path, headers={"User-Agent": "motion-director-public-styles"})
    with build_opener(NoRedirect()).open(req, timeout=10) as response:
        data = response.read(limit + 1)
    if len(data) > limit:
        raise ValueError("响应过大")
    return json.loads(data.decode("utf-8"))


def version(data):
    # 与目录中的 Git blob 编号比较，复用未变的随包文件和缓存，避免逐张重复请求。
    return hashlib.sha1(b"blob %d\0" % len(data) + data).hexdigest()


def parse(key, data):
    if not SLUG.fullmatch(key) or len(data) > LIMIT:
        raise ValueError("卡片名或大小无效")
    card = json.loads(data.decode("utf-8"))
    if not isinstance(card, dict) or card.get("id") != key:
        raise ValueError("卡片编号与文件名不一致")
    guide, tags = card.get("guide"), card.get("tags")
    if not isinstance(guide, dict) or not isinstance(tags, list) or not 1 <= len(tags) <= 12:
        raise ValueError("卡片缺少手法或关键词")
    fields = [card.get(k) for k in ("name", "use", "text")]
    fields += [guide.get(k) for k in ("layout", "motion", "rhythm", "adapt", "avoid")]
    if not all(isinstance(s, str) and s.strip() for s in fields + tags):
        raise ValueError("卡片文字无效")
    return card


def local_files():
    # 完整缓存记录当时的目录，已经从公共库撤下的卡不会被旧包重新补入。
    # 首次离线或缓存损坏时，单独使用随包精选。绝不写入技能目录。
    try:
        if CACHE.is_symlink() or CACHE.stat().st_size > MAX_TOTAL * 2:
            raise ValueError("缓存不可用")
        entries = json.loads(CACHE.read_text(encoding="utf-8"))
        if not isinstance(entries, dict) or not entries:
            raise ValueError("缓存为空")
        files = {}
        for key, encoded in entries.items():
            if not isinstance(encoded, str):
                raise ValueError("缓存格式无效")
            data = base64.b64decode(encoded, validate=True)
            parse(key, data)
            files[key] = data
        return files, "本机公共缓存"
    except ERRORS:
        files = {}
        for path in BUNDLED.glob("*.json"):
            try:
                if path.is_symlink() or path.stat().st_size > LIMIT:
                    continue
                data = path.read_bytes()
                parse(path.stem, data)
                files[path.stem] = data
            except ERRORS:
                continue
        return files, "随包精选"


def refresh(previous):
    entries = request(INDEX, 2 * 1024 * 1024)
    # 目录达到接口的截断边界时，不能把缺页当作删除。失败时继续保留上次完整快照。
    if not isinstance(entries, list) or len(entries) >= 1000:
        raise ValueError("无法确认目录完整性")
    wanted = {}
    total = 0
    for item in entries:
        if not isinstance(item, dict) or not isinstance(item.get("name"), str):
            raise ValueError("目录格式无效")
        name = item["name"]
        if not name.endswith(".json"):
            continue
        key, sha, size = name[:-5], item.get("sha"), item.get("size")
        if (item.get("type") != "file" or not SLUG.fullmatch(key) or key in wanted
                or not isinstance(sha, str) or not re.fullmatch("[0-9a-f]{40}", sha)
                or type(size) is not int or not 0 < size <= LIMIT):
            raise ValueError("目录项无效")
        wanted[key] = (sha, size)
        total += size
    if not wanted or total > MAX_TOTAL:
        raise ValueError("目录为空或过大")

    def read_one(key):
        sha, size = wanted[key]
        data = previous.get(key, b"")
        if version(data) != sha:
            # 只按目录给出的版本取固定仓库中的 JSON，忽略条目中的外部链接。
            blob = request("/git/blobs/" + sha, 2 * LIMIT)
            if (not isinstance(blob, dict) or blob.get("encoding") != "base64"
                    or not isinstance(blob.get("content"), str)):
                raise ValueError("卡片响应无效")
            data = base64.b64decode("".join(blob["content"].split()), validate=True)
        if len(data) != size or version(data) != sha:
            raise ValueError("文件版本不一致")
        parse(key, data)
        return key, data

    with ThreadPoolExecutor(max_workers=4) as pool:
        return dict(pool.map(read_one, wanted))


def save(files):
    # 在同一目录原子替换，避免中断时破坏上次缓存。缓存仅含公开卡片的原始字节。
    CACHE.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=CACHE.parent) as tmp:
        target = Path(tmp) / "cards.json"
        target.write_text(json.dumps({k: base64.b64encode(v).decode("ascii")
                                      for k, v in files.items()}), encoding="utf-8")
        os.replace(target, CACHE)


def search(query="", offline=False, full=False):
    files, source = local_files()
    warning = ""
    if not offline:
        try:
            updated = refresh(files)
        except ERRORS:
            warning = "未能核实最新公共库，可能是网络、限流或卡片校验问题。当前为离线结果。"
        else:
            if updated != files or source != "本机公共缓存":
                try:
                    save(updated)
                except OSError:
                    warning = "在线读取成功，未能更新本机缓存。"
            files, source = updated, "GitHub main"
    results = []
    for key, data in sorted(files.items()):
        card = parse(key, data)
        if query.casefold() in json.dumps(card, ensure_ascii=False).casefold():
            results.append(card if full else {k: card[k] for k in ("id", "name", "use", "tags")})
    if not files:
        warning += "没有可用的公共卡，可使用基础方向或自行设计。"
    return {"source": source, "warning": warning, "total": len(files), "cards": results}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("query", nargs="?", default="", help="在本机搜索关键词或编号")
    parser.add_argument("--offline", action="store_true", help="只读公共缓存或随包精选")
    parser.add_argument("--full", action="store_true", help="显示匹配卡的完整内容")
    args = parser.parse_args()
    print(json.dumps(search(args.query, args.offline, args.full), ensure_ascii=False, indent=2))
