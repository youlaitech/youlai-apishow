import type { IncomingMessage, ServerResponse } from "node:http";
import type { NextFunction } from "./types.js";

const HOP_BY_HOP = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
]);

/**
 * 把界面发出的调试请求转发到 upstream。
 * 未配置 upstream 时交给 next()（宿主自行处理或 404）。
 */
export async function proxyToUpstream(
  req: IncomingMessage,
  res: ServerResponse,
  upstream: string | undefined,
  next?: NextFunction
): Promise<void> {
  if (!upstream) {
    next?.();
    return;
  }
  try {
    const path = req.url ?? "/";
    const target = new URL(upstream.replace(/\/+$/, "") + path);
    const headers: Record<string, string> = {};
    for (const [key, value] of Object.entries(req.headers)) {
      const name = key.toLowerCase();
      if (value === undefined || HOP_BY_HOP.has(name) || name === "host") {
        continue;
      }
      headers[name] = Array.isArray(value) ? value.join(", ") : value;
    }
    headers.host = target.host;

    const method = req.method ?? "GET";
    const hasBody = method !== "GET" && method !== "HEAD";
    const body = hasBody ? await readBody(req) : undefined;

    const response = await fetch(target, {
      method,
      headers,
      body: body === undefined ? undefined : new Uint8Array(body),
    });

    const responseHeaders: Record<string, string> = {};
    for (const [key, value] of response.headers.entries()) {
      // fetch 已解压响应体，content-encoding 必须剔除，否则浏览器按 gzip 再解一次会失败
      if (HOP_BY_HOP.has(key.toLowerCase()) || key.toLowerCase() === "content-encoding") {
        continue;
      }
      responseHeaders[key] = value;
    }
    const buffer = Buffer.from(await response.arrayBuffer());
    responseHeaders["content-length"] = String(buffer.length);
    res.writeHead(response.status, responseHeaders);
    res.end(method === "HEAD" ? undefined : buffer);
  } catch (error: unknown) {
    if (res.headersSent) {
      return;
    }
    const message = error instanceof Error ? error.message : "代理请求失败";
    res.writeHead(502, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Apishow 代理请求失败：" + message);
  }
}

function readBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}
