import { homedir } from "node:os";
import { join, resolve } from "node:path";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  realpathSync,
  symlinkSync,
} from "node:fs";

// 只创建指向仓库源码的目录链接。个人目录里若已有同名技能，保留原内容并明确报告冲突。
const repo = resolve(import.meta.dirname, "..");
const dirs = process.argv.slice(2);
if (!dirs.length)
  dirs.push(
    join(homedir(), ".agents/skills"),
    join(homedir(), ".gemini/config/skills"),
  );
const wanted = [];
for (const parent of dirs) {
  for (const name of ["jingxu-review", "motion-director", "style-extractor"]) {
    const src = join(repo, "skills", name),
      dst = resolve(parent, name);
    if (!existsSync(join(src, "SKILL.md"))) throw Error("缺少技能正文 " + src);
    if (lstatSync(dst, { throwIfNoEntry: false })) {
      if (!existsSync(dst) || realpathSync(dst) !== realpathSync(src))
        throw Error("保留已有技能，未覆盖 " + dst);
    } else wanted.push({ parent, src, dst });
  }
}
for (const { parent, src, dst } of wanted) {
  mkdirSync(parent, { recursive: true });
  symlinkSync(src, dst, "dir");
  console.log("已连接", dst);
}
console.log("三个技能均已就绪。请在新的 Agent 会话中使用。");
