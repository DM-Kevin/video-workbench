import { statSync } from "node:fs";
import type { TimelineProject } from "@workbench/schema";
import { read, write, timelineRevision } from "../store/project-store";

// 已有工程使用固定文件名。把凭证写在产物旁，既保留原下载地址，又避免把上次导出的
// 同名文件交给新一轮视觉复核。用文件标识、字节数和纳秒修改时间检测本地覆盖，无需扫描整段视频。
function stamp(path: string) {
  const s = statSync(path, { bigint: true });
  if (!s.isFile() || s.size === 0n) throw Error("质检产物为空");
  return [s.ino, s.size, s.mtimeNs].join("-");
}

// 必须在渲染成功后调用，传入渲染开始时所用的时间线，不能中途按磁盘上的新稿补签旧版。
// 节奏报告额外绑定被分析的视频。样片检测结果不能代替之后的全片检测结果。
export function recordEvidence(
  path: string,
  t: TimelineProject,
  source?: string,
) {
  write(path + ".qa.json", {
    revision: timelineRevision(t),
    file: stamp(path),
    source: source && stamp(source),
  });
}

function current(path: string, revision: string, source?: string) {
  try {
    const meta = read(path + ".qa.json");
    return (
      meta.revision === revision &&
      meta.file === stamp(path) &&
      meta.source === (source && stamp(source))
    );
  } catch {
    // 旧工程、生成中断、文件被移走、凭证写到一半，都只意味着需重新生成证据。
    return false;
  }
}

export function currentRender(d: string, t: TimelineProject) {
  const revision = timelineRevision(t);
  return ["full", "sample", "preview-half"]
    .map((name) => d + "/exports/" + name + ".mp4")
    .find((path) => current(path, revision));
}

export function currentEvidence(d: string, t: TimelineProject) {
  const revision = timelineRevision(t);
  const sheet = d + "/qa/contact_sheet.png";
  const joins = d + "/qa/joins_strip.png";
  const pace = d + "/qa/pace_report.json";
  const render = currentRender(d, t);
  return {
    contactSheet: current(sheet, revision) ? sheet : undefined,
    joinsStrip: current(joins, revision) ? joins : undefined,
    paceReport: render && current(pace, revision, render) ? pace : undefined,
  };
}
