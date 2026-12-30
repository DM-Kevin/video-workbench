import { resolve } from "node:path";
import {
  styleLibrary,
  type StyleEntry,
  type StyleCatalog,
} from "@workbench/schema";
import {
  catalog,
  operate,
} from "../../../../skills/style-extractor/scripts/library.mjs";

// 项目里只放主动精选的共享方法。个人参考片记录和待看片链接由独立技能保存在用户目录。
// 服务和命令行每次读取最新快照，另一位 Agent 新加卡后无需重启，也不把 Node 文件接口打进浏览器。
const sharedDir = resolve(import.meta.dirname, "../../../../styles/shared");

export function readStyleLibrary(): StyleCatalog {
  const { cards, pending, warnings } = catalog(sharedDir);
  const result: StyleEntry[] = [...styleLibrary];
  for (const card of cards) {
    if (
      result.some(
        (c) =>
          c.id === card.id ||
          c.name === card.name ||
          c.id === card.name ||
          c.name === card.id,
      )
    ) {
      warnings.push("重复的风格名称或编号 " + card.id + " 已跳过");
    } else result.push(card);
  }
  return { cards: result, pending, warnings };
}

export function styleCommand(action: string = "list", value?: string) {
  const { cards, pending, warnings } = readStyleLibrary();
  if (action === "list") {
    const q = value?.toLowerCase();
    return {
      cards: cards.filter(
        (c) => !q || JSON.stringify(c).toLowerCase().includes(q),
      ),
      pending,
      warnings,
    };
  }
  if (action === "show") {
    const selected = cards.find((c) => c.id === value || c.name === value);
    if (!selected) throw Error("没有找到该风格");
    return selected;
  }
  return operate(action, value, {
    sharedDir,
    output: sharedDir,
    existing: cards,
  });
}
