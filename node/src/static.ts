import { createReadStream, statSync } from "node:fs";
import path from "node:path";
import type { ServerResponse } from "node:http";

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".txt": "text/plain; charset=utf-8",
};

// dist/static.js → 包根目录下的 ui/（模块级常量，避免每个请求重复 resolve）
const UI_DIRECTORY = path.resolve(__dirname, "..", "ui");

/**
 * 提供界面静态文件（index.html 与 assets 下的 hash 资源）。
 * 命中返回 true；未命中或路径非法返回 false，交给调用方处理。
 */
export function serveUiStatic(subPath: string, res: ServerResponse): boolean {
  let relative = subPath.replace(/^\/+/, "");
  if (relative === "" || relative.endsWith("/")) {
    relative += "index.html";
  }
  const resolved = path.resolve(UI_DIRECTORY, relative);
  if (!resolved.startsWith(UI_DIRECTORY + path.sep)) {
    return false; // 路径穿越
  }

  let size: number;
  try {
    const stat = statSync(resolved);
    if (!stat.isFile()) {
      return false;
    }
    size = stat.size;
  } catch {
    return false;
  }

  const type = MIME_TYPES[path.extname(resolved).toLowerCase()] ?? "application/octet-stream";
  // assets/ 下是内容 hash 命名的构建产物，可长期缓存；index.html 必须每次校验
  const immutable = relative.startsWith("assets/");
  res.writeHead(200, {
    "Content-Type": type,
    "Content-Length": size,
    "Cache-Control": immutable ? "public, max-age=31536000, immutable" : "no-cache",
  });
  if (res.req?.method === "HEAD") {
    res.end();
    return true;
  }
  createReadStream(resolved).pipe(res);
  return true;
}
