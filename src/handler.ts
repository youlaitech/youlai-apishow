import type { IncomingMessage, ServerResponse } from "node:http";
import { InvalidDocumentError, resolveDocument } from "./document.js";
import type {
  ApishowMiddleware,
  ApishowOptions,
  ApishowRuntimeConfig,
  NextFunction,
} from "./types.js";
import { readUiFile, renderIndex } from "./ui.js";

const TEXT_TYPE = "text/plain; charset=utf-8";
const HTML_TYPE = "text/html; charset=utf-8";
const JSON_TYPE = "application/json; charset=utf-8";

const STATIC_FILES: Record<string, { file: string; type: string }> = {
  "/app.js": { file: "app.js", type: "text/javascript; charset=utf-8" },
  "/style.css": { file: "style.css", type: "text/css; charset=utf-8" },
};

function notFound(res: ServerResponse): void {
  respond(res, 404, TEXT_TYPE, "Not Found");
}

/**
 * 创建可交给 Node HTTP 服务的请求处理器。
 */
export function createApishowHandler(
  options: ApishowOptions = {}
): (req: IncomingMessage, res: ServerResponse) => void {
  const middleware = createMiddleware(options);
  return (req, res) => middleware(req, res, () => notFound(res));
}

/**
 * 创建 Connect 风格中间件。
 */
export function apishow(options: ApishowOptions = {}): ApishowMiddleware {
  return createMiddleware(options);
}

function createMiddleware(options: ApishowOptions): ApishowMiddleware {
  const route = normalizeRoute(options.route);
  return (req, res, next) => {
    void handle(req, res, next, route, options).catch((error: unknown) => {
      if (res.headersSent) {
        return;
      }
      const message = error instanceof Error ? error.message : "文档服务异常";
      const status = error instanceof InvalidDocumentError ? 400 : 500;
      respond(res, status, JSON_TYPE, JSON.stringify({ error: message }));
    });
  };
}

async function handle(
  req: IncomingMessage,
  res: ServerResponse,
  next: NextFunction | undefined,
  route: string,
  options: ApishowOptions
): Promise<void> {
  if (req.method !== "GET" && req.method !== "HEAD") {
    respond(res, 405, TEXT_TYPE, "Method Not Allowed");
    return;
  }

  const pathname = resolvePathname(req, route);
  if (pathname === undefined) {
    next?.();
    return;
  }

  if (pathname === "/" || pathname === "/index.html") {
    respond(res, 200, HTML_TYPE, renderIndex(createRuntimeConfig(route, options)));
    return;
  }

  if (pathname === "/openapi.json") {
    const document = await resolveDocument(options);
    if (!document) {
      respond(
        res,
        404,
        JSON_TYPE,
        JSON.stringify({ error: "未配置 document，请改用 docUrl 指向已有文档端点" })
      );
      return;
    }
    respond(res, 200, JSON_TYPE, JSON.stringify(document));
    return;
  }

  const staticFile = STATIC_FILES[pathname];
  if (staticFile) {
    respond(res, 200, staticFile.type, readUiFile(staticFile.file));
    return;
  }

  if (next) {
    next();
  } else {
    notFound(res);
  }
}

function resolvePathname(req: IncomingMessage, route: string): string | undefined {
  const raw = (req.url ?? "/").split("?")[0];
  if (raw === route) {
    return "/";
  }
  if (raw.startsWith(`${route}/`)) {
    return safeDecode(raw.slice(route.length));
  }

  const originalUrl = (req as IncomingMessage & { originalUrl?: string }).originalUrl;
  if (originalUrl?.startsWith(`${route}/`)) {
    return safeDecode(originalUrl.slice(route.length).split("?")[0]);
  }
  if (route === "/") {
    return safeDecode(raw);
  }
  return undefined;
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function normalizeRoute(route: string | undefined): string {
  const trimmed = (route ?? "apishow").replace(/^\/+|\/+$/g, "");
  return trimmed ? `/${trimmed}` : "/";
}

function createRuntimeConfig(
  route: string,
  options: ApishowOptions
): ApishowRuntimeConfig {
  const prefix = route === "/" ? "" : route;
  return {
    docUrl: options.document ? `${prefix}/openapi.json` : (options.docUrl ?? "/v3/api-docs"),
    title: options.title ?? "API 文档",
    theme: options.theme ?? "dark",
  };
}

function respond(
  res: ServerResponse,
  status: number,
  contentType: string,
  body: string
): void {
  if (res.headersSent) {
    return;
  }
  res.writeHead(status, {
    "Content-Type": contentType,
    "Cache-Control": "no-cache",
  });
  res.end(res.req?.method === "HEAD" ? undefined : body);
}
