import React from "react";
import { createRoot } from "react-dom/client";
// 教学片有独立的画幅、字号和样式。按入口加载，避免口播工作台的全局按钮样式进入播放器。
if (new URLSearchParams(location.search).has("lesson")) {
  void import("./course/standalone");
} else {
  void Promise.all([import("./App"), import("./style.css")]).then(
    ([{ App }]) => {
      createRoot(document.getElementById("root")!).render(<App />);
    },
  );
}
