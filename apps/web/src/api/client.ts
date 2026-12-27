export const base = "/api/projects";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function request(
  path: string,
  body?: unknown,
  ifMatch?: string,
  method = body === undefined ? "GET" : "POST",
) {
  if (ifMatch !== undefined && !/^"[a-f0-9]{64}"$/i.test(ifMatch))
    throw Error("时间线版本无效，已暂停保存，请重新加载");
  const file = body instanceof File;
  const r = await fetch(base + path, {
    method,
    headers:
      body === undefined
        ? {}
        : {
            "Content-Type": file
              ? "application/octet-stream"
              : "application/json",
            ...(ifMatch ? { "If-Match": ifMatch } : {}),
          },
    body: file ? body : JSON.stringify(body),
  });
  const data = await r.json();
  if (!r.ok) throw new ApiError(r.status, data.message);
  return { data, headers: r.headers };
}
export async function api(path = "", body?: unknown, ifMatch?: string) {
  return (await request(path, body, ifMatch)).data;
}

// 时间线与版本号必须来自同一个响应。保留强 ETag 的双引号，禁止缺失时退回无条件写入。
export async function timelineRequest(
  path: string,
  edit?: { draft: object; etag: string },
) {
  if (edit && !edit.etag) throw Error("缺少时间线版本，已暂停保存，请重新加载");
  const { data, headers } = await request(
    path + "timeline",
    edit?.draft,
    edit?.etag,
    edit ? "PUT" : "GET",
  );
  const etag =
    headers.get("ETag") ??
    (edit && data.revision ? '"' + data.revision + '"' : "");
  if (!/^"[a-f0-9]{64}"$/i.test(etag))
    throw Error("时间线版本无效，请检查工作台服务是否已更新");
  return { data, etag };
}
export const events = (id: string) =>
  new EventSource(base + "/" + id + "/events");
