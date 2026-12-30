import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { reviewChanges, type ReviewState } from "@workbench/schema";

// 只在本机计算已完成项目出现过的主题，不建立用户档案、不复制原话或素材。一个项目里
// 同一主题返修再多次也只记一次。跳过旧工程、损坏文件及符号链接，绝不因复盘阻塞交片。
export function recurringTopics(root: string, current: string) {
  const counts = new Map<string, number>();
  let dirs;
  try {
    dirs = readdirSync(root, { withFileTypes: true });
  } catch {
    return [];
  }
  for (const dir of dirs) {
    if (
      !dir.isDirectory() ||
      dir.name === current ||
      !/^[\w-]+$/.test(dir.name)
    )
      continue;
    const file = join(root, dir.name, "review.json");
    try {
      const info = lstatSync(file);
      if (!info.isFile() || info.size > 8 * 1024 * 1024) continue;
      const data: ReviewState = JSON.parse(readFileSync(file, "utf8"));
      if (
        data.projectId !== dir.name ||
        !["approved", "exported"].includes(data.phase)
      )
        continue;
      const seen = new Set(reviewChanges(data).flatMap((row) => row.topics));
      for (const topic of seen)
        if (topic !== "其他") counts.set(topic, (counts.get(topic) ?? 0) + 1);
    } catch {
      continue;
    }
  }
  return [...counts]
    .filter(([, projects]) => projects >= 2)
    .sort((a, b) => b[1] - a[1])
    .map(([topic, projects]) => ({ topic, projects }));
}
