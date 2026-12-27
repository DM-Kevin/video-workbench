import React from "react";
export function AgentTaskBanner({
  task,
  connected,
}: {
  task?: { taskPath: string; copyPrompt: string; annotatedPngUrl?: string };
  connected: boolean;
}) {
  return (
    <aside>
      {task ? (
        <>
          <small>{task.taskPath}</small>
          {task.annotatedPngUrl && <img src={task.annotatedPngUrl} />}
          <button
            onClick={() => navigator.clipboard.writeText(task.copyPrompt)}
          >
            一键复制给当前 Agent
          </button>
        </>
      ) : connected ? (
        "● 已同步"
      ) : (
        "○ 等待连接"
      )}
    </aside>
  );
}
