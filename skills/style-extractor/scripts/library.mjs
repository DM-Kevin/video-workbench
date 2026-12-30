/**
 * 无第三方依赖的本地风格库。脚本只保存和检索 Agent 的观察，不访问视频网站，
 * 不把下载、转码或自动猜测包装成“已看片”。用户库始终与安装目录分离。
 */
import { createHash, randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import {
  realpathSync,
  existsSync,
  lstatSync,
  readFileSync,
  readdirSync,
  linkSync,
  mkdirSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { fileURLToPath } from "node:url";

export const libraryRoot = () => {
  const dir = process.env.JINGXU_STYLE_DIR;
  if (dir && resolve(dir) !== dir.replace(/\/+$/, ""))
    throw Error("JINGXU_STYLE_DIR 请使用绝对目录");
  return resolve(dir || join(homedir(), ".jingxu", "styles"));
};
const fields = ["id", "name", "use", "text", "tags", "colors", "guide"];
const fail = (message) => {
  throw Error(message);
};
const object = (value, keys) => {
  if (
    !value ||
    Array.isArray(value) ||
    typeof value !== "object" ||
    Object.keys(value).some((k) => !keys.includes(k))
  )
    fail("字段超出风格卡格式，请检查 " + keys.join(" / "));
};
const line = (value, key, max = 300) => {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.length > max ||
    /[\x00-\x08\x0B-\x1F]/.test(value)
  )
    fail(key + " 必须是非空短文字，最长 " + max + " 字");
  return value.trim();
};
const slug = (v) => {
  if (typeof v !== "string" || !/^[a-z][a-z0-9-]{0,54}$/.test(v))
    fail("id 需以小写字母开头，仅接受小写字母、数字和短横线");
  return v;
};

// 只保留可识别作品的常见公开链接。去掉签名、口令、追踪参数和锚点。只做字符串处理，不发网络请求。
// 链接带权限或来源不在这些站点时使用本地来源简称，不存私人文件路径。
export function cleanUrl(value) {
  const u = new URL(line(value, "来源链接", 4096));
  if (
    !["https:", "http:"].includes(u.protocol) ||
    u.username ||
    u.password ||
    u.port
  )
    fail("仅支持标准视频分享网址");
  const host = u.hostname.toLowerCase().replace(/^(www\.|m\.)/, "");
  const path = u.pathname.replace(/\/+$/, "");
  if (["youtu.be", "youtube.com", "music.youtube.com"].includes(host)) {
    const id =
      host === "youtu.be"
        ? path.split("/")[1]
        : path === "/watch"
          ? u.searchParams.get("v")
          : path.match(/^\/(?:shorts|embed|live)\/([^/]+)/)?.[1];
    if (!id || !/^[\w-]{6,32}$/.test(id)) fail("请提供具体 YouTube 视频");
    return "https://www.youtube.com/watch?v=" + id;
  }
  if (host === "douyin.com") {
    const id =
      path.match(/^\/video\/(\d+)$/)?.[1] || u.searchParams.get("modal_id");
    if (!id || !/^\d+$/.test(id)) fail("请提供具体抖音作品");
    return "https://www.douyin.com/video/" + id;
  }
  if (host === "xiaohongshu.com") {
    const id = path.match(
      /^\/(?:explore|discovery\/item|user\/profile\/[^/]+)\/([\w-]+)$/,
    )?.[1];
    if (id) return "https://www.xiaohongshu.com/explore/" + id;
  }
  if (host === "bilibili.com" && /^\/video\/[a-zA-Z0-9]+$/.test(path))
    return "https://www.bilibili.com" + path;
  if (
    ["v.douyin.com", "xhslink.com", "b23.tv"].includes(host) &&
    /^\/[\w/-]+$/.test(path)
  )
    return "https://" + host + path;
  fail("无法安全精简这个链接。请使用作品页，或只填来源简称。");
}

export function validateCard(raw, shared = false) {
  object(raw, [...fields, "source", "moments"]);
  const {
    id,
    name,
    use,
    text,
    tags,
    colors = [],
    guide,
    source,
    moments,
  } = raw;
  if (!Array.isArray(tags) || !tags.length || tags.length > 12)
    fail("请填 1 至 12 个检索词");
  if (
    !Array.isArray(colors) ||
    colors.length > 6 ||
    colors.some((c) => typeof c !== "string" || !/^#[0-9a-f]{6}$/i.test(c))
  )
    fail("参考色需为六位十六进制，可留空");
  const clean = {
    id: slug(id),
    name: line(name, "名称", 64),
    use: line(use, "适用情境", 120),
    text: line(text, "样片提案", 400),
    tags: [...new Set(tags.map((t) => line(t, "关键词", 32)))],
    colors,
    guide: {},
  };
  const required = ["layout", "motion", "rhythm", "adapt", "avoid"];
  object(guide, [...required, "sound"]);
  for (const key of required) clean.guide[key] = line(guide[key], key);
  if (guide.sound !== undefined)
    clean.guide.sound = line(guide.sound, "声画关系");
  // 只有经过主动精简的共享卡可以没有原片信息。个人库必须先看过实际画面，至少说明一段因果关系。
  if (shared && source === undefined && moments === undefined) return clean;
  object(source, ["label", "url", "basis", "audio"]);
  if (
    !["viewed", "notes"].includes(source.basis) ||
    !["heard", "unavailable", "silent"].includes(source.audio)
  )
    fail("标明证据来自看片还是历史记录，以及能否听见声音");
  if ((source.audio === "heard") !== !!clean.guide.sound)
    fail("听过声音才写 sound。未核听时省略，已核听时写明与画面的关系。");
  clean.source = {
    label: line(source.label, "来源简称", 120),
    basis: source.basis,
    audio: source.audio,
  };
  if (source.url) clean.source.url = cleanUrl(source.url);
  if (!Array.isArray(moments) || !moments.length || moments.length > 15)
    fail("至少提供一处带秒数的画面证据，最多十五处");
  clean.moments = moments.map((m) => {
    object(m, ["start", "end", "cue", "picture", "sound"]);
    if (
      !Number.isFinite(m.start) ||
      !Number.isFinite(m.end) ||
      m.start < 0 ||
      m.end <= m.start
    )
      fail("片段起止秒数有误");
    const point = {
      start: m.start,
      end: m.end,
      cue: line(m.cue, "口播意图或触发点"),
      picture: line(m.picture, "画面变化"),
    };
    if (m.sound !== undefined) {
      if (source.audio !== "heard") fail("未听到音频，不能填写片段音效");
      point.sound = line(m.sound, "实际听到的声音");
    }
    return point;
  });
  if (source.audio === "heard" && !clean.moments.some((m) => m.sound))
    fail("请写出实际听过的一处声音证据");
  return clean;
}

// 扫描只读取有限大小的普通 JSON，拒绝目录链接和卡片软链接。单文件损坏不影响其他风格或审片。
function readJson(path) {
  if (path !== 0) {
    const stat = lstatSync(path);
    if (!stat.isFile() || stat.size > 131072)
      fail("只读取 128 KiB 内的普通风格卡文件");
  }
  return JSON.parse(readFileSync(path, "utf8"));
}
function scan(root, parse, warnings) {
  const out = [];
  try {
    if (!existsSync(root)) return out;
    if (!lstatSync(root).isDirectory()) fail("风格库目录不可用");
    for (const name of readdirSync(root).sort()) {
      if (!name.endsWith(".json")) continue;
      try {
        const value = parse(readJson(join(root, name)));
        if (name !== value.id + ".json") fail("文件名与 id 不一致");
        out.push(value);
      } catch {
        warnings.push(name + " 格式无效，已跳过");
      }
    }
  } catch {
    warnings.push("无法读取风格库目录，请检查权限");
  }
  return out;
}

export function catalog(sharedDir, root = libraryRoot()) {
  const warnings = [];
  const cards = scan(root, (r) => validateCard(r), warnings).map((c) => ({
    ...c,
    origin: "local",
  }));
  if (sharedDir) {
    for (const c of scan(sharedDir, (r) => validateCard(r, true), warnings)) {
      // 当同一张卡已经精选到共享库，本机优先保留带时间码的原版。
      if (!cards.some((local) => local.id === c.id))
        cards.push({ ...c, origin: "shared" });
    }
  }
  const pending = scan(
    join(root, "pending"),
    (r) => ({ id: slug(r.id), url: cleanUrl(r.url) }),
    warnings,
  ).filter((p) => !cards.some((c) => c.source?.url === p.url));
  return { cards, pending, warnings };
}

function publish(root, id, data) {
  mkdirSync(root, { recursive: true, mode: 0o700 });
  if (!lstatSync(root).isDirectory()) fail("拒绝沿目录链接写入风格库");
  const dest = join(root, slug(id) + ".json");
  const temp = join(root, "." + randomUUID() + ".tmp");
  // 先在同一目录写完临时文件，再一次性发布。两个 Agent 同时保存同一 id 时也不会覆盖旧卡。
  writeFileSync(temp, JSON.stringify(data, null, 2) + "\n", {
    mode: 0o600,
    flag: "wx",
  });
  try {
    linkSync(temp, dest);
  } finally {
    unlinkSync(temp);
  }
  return dest;
}

export function saveCard(raw, root = libraryRoot(), existing = []) {
  const value = validateCard(raw);
  const { cards } = catalog(undefined, root);
  const prior = cards.find((c) => c.id === value.id);
  if (prior) {
    const { origin, ...stored } = prior;
    if (JSON.stringify(value) === JSON.stringify(stored))
      return { id: value.id, name: value.name, saved: false, reason: "已入库" };
    fail("该编号已有其他内容，保留旧卡。请核对或使用新的版本编号");
  }
  const dup = [...cards, ...existing].find(
    (c) =>
      c.id === value.id ||
      c.name === value.name ||
      c.id === value.name ||
      c.name === value.id ||
      (value.source.url &&
        c.source?.url === value.source.url &&
        c.moments?.[0]?.start === value.moments[0].start),
  );
  if (dup) fail("已有同名或同片段的风格 " + dup.id + "，请先查看原卡");
  const path = publish(root, value.id, value);
  return {
    id: value.id,
    name: value.name,
    saved: true,
    path,
    audio: value.source.audio,
    examples: value.moments.length,
  };
}

export function queue(url, root = libraryRoot()) {
  const clean = cleanUrl(url);
  const id =
    "link-" + createHash("sha256").update(clean).digest("hex").slice(0, 18);
  const { cards, pending } = catalog(undefined, root);
  if (cards.find((c) => c.source?.url === clean))
    return { state: "已入库", url: clean };
  if (!pending.some((p) => p.url === clean)) {
    if (existsSync(root) && !lstatSync(root).isDirectory())
      fail("风格库目录不可用");
    publish(join(root, "pending"), id, { id, url: clean });
  }
  return { state: "待看片", id, url: clean };
}

// 只选取可复用的创作方法，导出后仍须核对自由文字。这个动作不会提交 Git 或联网。
export function exportGuide(id, dir, root = libraryRoot()) {
  const card = catalog(undefined, root).cards.find((c) => c.id === slug(id));
  if (!card) fail("本机没有这张风格卡");
  const clean = Object.fromEntries(fields.map((k) => [k, card[k]]));
  if (
    /https?:\/\/|\/Users\/|\/home\/|[A-Za-z]:\\|\/private\/|\/tmp\/|(?:token|cookie|password)\s*[:=]/i.test(
      JSON.stringify(clean),
    )
  )
    fail("可共享文字中含链接、路径或敏感字段，请先检查");
  return {
    path: publish(dir, card.id, clean),
    message: "已在本机导出方法。请复查自由文字，未提交或上传。",
  };
}

export function operate(
  action,
  value,
  { root = libraryRoot(), sharedDir, existing = [], output } = {},
) {
  if (action === "save")
    return saveCard(readJson(value === "-" ? 0 : value), root, existing);
  if (action === "queue") return queue(value, root);
  if (action === "export" && output) return exportGuide(value, output, root);
  const { cards, pending, warnings } = catalog(sharedDir, root);
  if (action === "list")
    return {
      cards: cards.filter(
        (c) =>
          !value ||
          JSON.stringify(c).toLowerCase().includes(value.toLowerCase()),
      ),
      pending,
      warnings,
    };
  if (action === "show") {
    const item = cards.find((c) => c.id === value || c.name === value);
    if (!item) fail("未找到该卡");
    return item;
  }
  fail(
    "用法：node library.mjs save 卡片.json|- / list [关键词] / show 编号 / queue 分享网址 / export 编号 输出目录",
  );
}
if (
  process.argv[1] &&
  existsSync(process.argv[1]) &&
  realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    const [action, value, output] = process.argv.slice(2);
    console.log(JSON.stringify(operate(action, value, { output }), null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
