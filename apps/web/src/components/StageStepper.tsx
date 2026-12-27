import React from "react";
import type { Stage } from "../state/useWorkbenchStore";
export function StageStepper({
  stage,
  change,
  locked,
}: {
  stage: Stage;
  change: (s: Stage) => void;
  locked: boolean;
}) {
  return (
    <nav>
      {["逐字稿", "分镜编排", "预览微调", "质检导出"].map((name, i) => (
        <button
          key={name}
          disabled={i > 0 && !locked}
          className={stage === i + 1 ? "active" : ""}
          onClick={() => {
            if (
              i === 0 &&
              stage > 1 &&
              !confirm("重新粗剪将重新生成后续分镜，确定返回？")
            )
              return;
            change((i + 1) as Stage);
          }}
        >
          0{i + 1}　{name}
        </button>
      ))}
    </nav>
  );
}
