/**
 * 在第一次推送前检查一张普通投稿卡。只读指定文件、仓库共享卡和六个基础方向，
 * 不访问网络或个人库。输出只说明风险类别，避免把疑似隐私再抄进截图或日志。
 */
import { lstatSync, readFileSync, readdirSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { validateCard } from "../skills/style-extractor/scripts/library.mjs";

const root = resolve(import.meta.dirname, "..");
const shared = join(root, "styles/shared");

function readJson(path) {
  const stat = lstatSync(path);
  if (!stat.isFile() || stat.size > 128 * 1024) {
    throw Error("请提供 128 KiB 以内的普通 JSON 文件，不要使用软链接。");
  }
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    throw Error("无法解析 JSON，请检查编码、引号和逗号。");
  }
}

function check(file) {
  if (!file)
    throw Error("用法  node scripts/style-check.mjs <准备公开的卡片.json>");
  const path = resolve(file);
  const raw = readJson(path);
  // 有明确公开依据的署名案例由维护者单独审核。普通投稿仅收创作方法。
  if (
    raw &&
    typeof raw === "object" &&
    ["source", "moments", "code", "origin"].some((k) => k in raw)
  )
    throw Error(
      "检测到来源、看片片段或库内标记。请先导出分享版，勿提交个人原卡。",
    );
  const card = validateCard(raw, true);
  if (basename(path) !== card.id + ".json")
    throw Error("文件名须为卡片 id 加 .json。");

  // 用解析后的字段检查转义字符，并把全角字符转换成可匹配的形式。
  // 这些规则只过滤常见情况，不能识别所有真实人名、组织名称或商业信息。
  const values = [
    card.id,
    card.name,
    card.use,
    card.text,
    ...card.tags,
    ...Object.values(card.guide),
  ];
  const risks = [
    [
      "网址或本机路径",
      /(?:https?|file|s3|ftp):\/\/|(?:^|[^\w])(?:~\/|\/(?:users|home|private|tmp|volumes|mnt|root|data|var)\/|[a-z]:[\\/]|\\\\[^\\])/i,
    ],
    [
      "账号或联络信息",
      /[\w.+-]+@[\w-]+\.[a-z]{2,}|(?:^|\D)1[3-9]\d[- ]?\d{4}[- ]?\d{4}(?!\d)|(?:^|\D)\d{17}[\dx](?!\d)/i,
    ],
    [
      "凭据",
      /(?:api[_-]?key|password|token|cookie|secret|密钥|口令|密码)\s*[:=]|bearer\s+\S+|(?:gh[pousr]_|github_pat_|sk-)[\w-]{12,}|BEGIN [\w ]*PRIVATE KEY/i,
    ],
  ];
  for (const [label, pattern] of risks) {
    if (values.some((v) => pattern.test(v.normalize("NFKC"))))
      throw Error("可能含有" + label + "，请先改成虚构示例。");
  }

  // 导出的卡在个人库里必然有同名原件，所以只和共享库及基础方向比较。
  const entries = readJson(
    join(root, "skills/motion-director/references/styles.json"),
  );
  for (const name of readdirSync(shared)) {
    const other = join(shared, name);
    if (name.endsWith(".json") && other !== path) entries.push(readJson(other));
  }
  if (
    entries.some((x) =>
      [x.id, x.name].some((value) => value === card.name || value === card.id),
    )
  )
    throw Error("名称或 id 与已有方向重复。请换一个名称和编号，保留原卡。");
}

try {
  if (process.argv.length !== 3) throw Error("请指定一份待投稿的 JSON 文件。");
  check(process.argv[2]);
  console.log(
    "结构、重名和常见隐私检查通过。推送前请逐字复核人名、内部项目、数值与素材授权。",
  );
} catch (error) {
  console.error(
    error.code ? "无法读取文件，请检查路径和权限。" : error.message,
  );
  process.exitCode = 1;
}
