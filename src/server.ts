import http from "node:http";
import { createApishowHandler, normalizeRoute } from "./handler.js";
import type { ApishowOptions } from "./types.js";

export interface ApishowListenOptions {
  /** 监听端口，默认 8788。 */
  port?: number;
  /** 监听地址，默认 127.0.0.1。 */
  host?: string;
}

export interface ApishowServer {
  server: http.Server;
  /** 界面入口地址，例如 "http://127.0.0.1:8788/apishow/"。 */
  url: string;
}

/**
 * 创建挂载了 Apishow 的独立 HTTP 服务（CLI 使用，也可嵌入脚本）。
 * 根路径与 /doc.html 自动重定向到界面。
 */
export function createApishowServer(options: ApishowOptions = {}): http.Server {
  const handler = createApishowHandler(options);
  const route = normalizeRoute(options.route, "/apishow");
  return http.createServer((req, res) => {
    // /doc.html 的重定向由 handler 统一处理，这里只补根路径入口
    const path = (req.url ?? "/").split("?")[0];
    if (route !== "/" && path === "/") {
      res.writeHead(302, { Location: `${route}/` });
      res.end();
      return;
    }
    handler(req, res);
  });
}

/**
 * 创建并启动独立服务，返回服务实例与入口地址。
 */
export async function startApishowServer(
  options: ApishowOptions = {},
  listen: ApishowListenOptions = {}
): Promise<ApishowServer> {
  const server = createApishowServer(options);
  const port = listen.port ?? 8788;
  const host = listen.host ?? "127.0.0.1";
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, resolve);
  });
  const route = normalizeRoute(options.route, "/apishow");
  return { server, url: `http://${host}:${port}${route === "/" ? "/" : `${route}/`}` };
}
