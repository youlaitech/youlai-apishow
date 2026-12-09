import type { IncomingMessage, ServerResponse } from "node:http";
import { InvalidDocumentError, resolveDocument } from "./document.js";
import { forwardOrNext } from "./proxy.js";
import { serveUiStatic } from "./static.js";
import type { ApishowMiddleware, ApishowOptions, NextFunction } from "./types.js";

const JSON_TYPE = "application/json; charset=utf-8";
const TEXT_TYPE = "text/plain; charset=utf-8";

interface Context {
  route: string;
  docsPath: string;
  entry?: string;
  upstream?: string;
  options: ApishowOptions;
}

/**
 * 归一化路径：去首尾斜杠；空值归一为根路径 "/"
 */
export function normalizeRoute(route: string | undefined, fallback: string): string {
  const trimmed = (route ?? fallback).replace(/^\/+|\/+$/g, "");
  return trimmed ? `/${trimmed}` : "/";
}

/**
 * 创建 Connect 风格中间件。建议挂载在根路径：app.use(apishow({...}))
 * 端点布局：界面 /apishow、文档 /v3/api-docs（可用 route/docsPath 调整）
 */
export function apishow(options: ApishowOptions = {}): ApishowMiddleware {
  const ctx: Context = {
    route: normalizeRoute(options.route, "/apishow"),
    docsPath: normalizeRoute(options.docsPath, "/v3/api-docs"),
    entry: options.entry ? normalizeRoute(options.entry, "") : undefined,
    upstream: options.upstream?.trim() || undefined,
    options,
  };
  return (req, res, next) => {
    void handle(req, res, next, ctx).catch((error: unknown) => {
      if (res.headersSent) {
        return;
      }
      if (next) {
        next(error);
        return;
      }
      respondError(res, error);
    });
  };
}

/**
 * 创建可直接交给 http.createServer 的处理器（未匹配路径返回 404）
 */
export function createApishowHandler(
  options: ApishowOptions = {}
): (req: IncomingMessage, res: ServerResponse) => void {
  const middleware = apishow(options);
  return (req, res) => {
    middleware(req, res, (error?: unknown) => {
      if (res.headersSent) {
        return;
      }
      if (error !== undefined) {
        respondError(res, error);
        return;
      }
      res.writeHead(404, { "Content-Type": TEXT_TYPE });
      res.end("Not Found");
    });
  };
}

async function handle(
  req: IncomingMessage,
  res: ServerResponse,
  next: NextFunction | undefined,
  ctx: Context
): Promise<void> {
  const method = req.method ?? "GET";
  const path = effectivePath(req);
  // 根路径挂载时前缀为空串，避免拼出 "//" 这类非法路径
  const uiPrefix = ctx.route === "/" ? "" : ctx.route;

  // 非只读请求：界面与文档端点只支持 GET/HEAD，其余一律交给代理或宿主
  if (method !== "GET" && method !== "HEAD") {
    if (path === uiPrefix || path.startsWith(`${uiPrefix}/`)) {
      respondText(res, 405, "Method Not Allowed", { Allow: "GET, HEAD" });
    } else {
      await forwardOrNext(req, res, ctx.upstream, next);
    }
    return;
  }

  if (path === ctx.docsPath) {
    await serveDoc(res, ctx);
    return;
  }
  if (path === `${ctx.docsPath}/swagger-config`) {
    serveSwaggerConfig(res, ctx);
    return;
  }
  if (path.startsWith(`${ctx.docsPath}/`)) {
    await serveGroupDoc(res, path.slice(ctx.docsPath.length + 1), ctx);
    return;
  }

  if (ctx.entry) {
    // entry 是唯一界面入口，目录与旧 /doc.html 一律跳转过去；资源仍在 route 目录下
    if (path === ctx.entry) {
      serveIndex(res);
      return;
    }
    if (
      path === `${ctx.entry}/` ||
      path === "/doc.html" ||
      path === "/doc.html/" ||
      path === ctx.route ||
      path === `${uiPrefix}/`
    ) {
      redirect(res, ctx.entry);
      return;
    }
  } else {
    if (ctx.route !== "/" && (path === "/doc.html" || path === "/doc.html/")) {
      redirect(res, `${ctx.route}/`);
      return;
    }
    if (ctx.route !== "/" && path === ctx.route) {
      redirect(res, `${ctx.route}/`);
      return;
    }
    if (path === `${uiPrefix}/` || path === `${uiPrefix}/index.html`) {
      serveIndex(res);
      return;
    }
  }
  if (path.startsWith(`${uiPrefix}/`) && serveUiStatic(path.slice(uiPrefix.length), res)) {
    return;
  }

  await forwardOrNext(req, res, ctx.upstream, next);
}

/**
 * 单体模式文档端点：document 内置校验后直出；docUrl 服务端拉取后同源提供
 */
async function serveDoc(res: ServerResponse, ctx: Context): Promise<void> {
  const inline = await resolveDocument(ctx.options);
  if (inline) {
    respondJson(res, 200, inline);
    return;
  }
  if (ctx.options.docUrl) {
    await serveFetchedDoc(res, ctx.options.docUrl, ctx.upstream);
    return;
  }
  if (ctx.options.docs?.length && ctx.options.docs[0]?.url) {
    await serveFetchedDoc(res, ctx.options.docs[0].url, ctx.upstream);
    return;
  }
  respondJson(res, 404, { error: "No OpenAPI document configured: set document, docUrl or docs" });
}

/**
 * 网关模式：swagger-config 指向本服务的分组端点，浏览器全部同源请求
 * 未配置 docs 时返回 404，前端自动降级为单体模式
 */
function serveSwaggerConfig(res: ServerResponse, ctx: Context): void {
  const docs = ctx.options.docs;
  if (!docs?.length) {
    respondJson(res, 404, { error: "docs not configured; swagger-config requires multi-group mode" });
    return;
  }
  respondJson(res, 200, {
    urls: docs.map((doc) => ({
      name: doc.name,
      url: `${ctx.docsPath}/${encodeURIComponent(doc.name)}`,
    })),
  });
}

async function serveGroupDoc(
  res: ServerResponse,
  name: string,
  ctx: Context
): Promise<void> {
  // effectivePath 已对整条路径做过一次解码，此处不能重复解码（分组名含 % 会被破坏）
  const entry = ctx.options.docs?.find((doc) => doc.name === name);
  if (!entry) {
    respondJson(res, 404, { error: `Unknown document group: ${name}` });
    return;
  }
  await serveFetchedDoc(res, entry.url, ctx.upstream);
}

/**
 * 服务端拉取远程文档并同源返回；相对地址需要配置 upstream
 */
async function serveFetchedDoc(
  res: ServerResponse,
  url: string,
  upstream?: string
): Promise<void> {
  let target = url;
  if (!/^https?:\/\//i.test(url)) {
    if (!upstream) {
      respondJson(res, 400, { error: `Relative document URL requires upstream: ${url}` });
      return;
    }
    target = upstream.replace(/\/+$/, "") + url;
  }
  try {
    const response = await fetch(target, { headers: { accept: "application/json" } });
    if (!response.ok) {
      respondJson(res, 502, { error: `Failed to fetch document: ${response.status} ${target}` });
      return;
    }
    const body = await response.text();
    if (res.headersSent) {
      return;
    }
    res.writeHead(200, { "Content-Type": JSON_TYPE, "Cache-Control": "no-cache" });
    res.end(body);
  } catch (error: unknown) {
    if (res.headersSent) {
      return;
    }
    const message = error instanceof Error ? error.message : String(error);
    respondJson(res, 502, { error: `Failed to fetch document: ${message}` });
  }
}

/**
 * 解析请求路径：Express 挂载时优先 originalUrl（req.url 已被剥去挂载前缀）
 */
function effectivePath(req: IncomingMessage): string {
  const originalUrl = (req as IncomingMessage & { originalUrl?: string }).originalUrl;
  const raw = (originalUrl ?? req.url ?? "/").split("?")[0];
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/**
 * 输出界面 index.html；资源缺失时提示重新生成
 */
function serveIndex(res: ServerResponse): void {
  if (!serveUiStatic("/", res)) {
    respondText(res, 500, "Apishow UI assets missing: run npm run sync-ui in the package directory");
  }
}

function redirect(res: ServerResponse, location: string): void {
  res.writeHead(302, { Location: location });
  res.end();
}

function respondError(res: ServerResponse, error: unknown): void {
  const message = error instanceof Error ? error.message : "Document service error";
  const status = error instanceof InvalidDocumentError ? 400 : 500;
  respondJson(res, status, { error: message });
}

function respondJson(res: ServerResponse, status: number, body: unknown): void {
  if (res.headersSent) {
    return;
  }
  res.writeHead(status, { "Content-Type": JSON_TYPE, "Cache-Control": "no-cache" });
  res.end(res.req?.method === "HEAD" ? undefined : JSON.stringify(body));
}

function respondText(
  res: ServerResponse,
  status: number,
  body: string,
  headers: Record<string, string> = {}
): void {
  if (res.headersSent) {
    return;
  }
  res.writeHead(status, { "Content-Type": TEXT_TYPE, ...headers });
  res.end(res.req?.method === "HEAD" ? undefined : body);
}
