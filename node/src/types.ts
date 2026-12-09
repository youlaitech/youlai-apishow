import type { IncomingMessage, ServerResponse } from "node:http";

/**
 * OpenAPI 3 文档（3.0/3.1/3.2 均可渲染，Swagger 2 不支持）
 */
export interface OpenApiDocument {
  openapi?: string;
  info?: Record<string, unknown>;
  servers?: Array<{ url?: string; description?: string }>;
  paths?: Record<string, Record<string, unknown>>;
  components?: Record<string, unknown>;
  [key: string]: unknown;
}

/** 多分组（网关模式）中的一组文档。 */
export interface ApishowDocEntry {
  /** 分组名，显示在界面顶部服务切换器中。 */
  name: string;
  /** 该组文档地址：绝对 URL，或配置了 upstream 时以 "/" 开头的相对路径；由服务端代理，避免浏览器跨域。 */
  url: string;
}

/**
 * 中间件选项。端点布局：界面 /apishow、文档 /v3/api-docs，建议把中间件挂在根路径
 */
export interface ApishowOptions {
  /** 界面挂载路径，默认 "/apishow"。 */
  route?: string;
  /** 文档端点路径，默认 "/v3/api-docs"。 */
  docsPath?: string;
  /** 界面入口路径，例如 "/doc.html"；配置后 route 目录与 /doc.html 均跳转到该地址。 */
  entry?: string;
  /** 内置文档：对象或返回文档的函数（单体模式），优先于 docUrl。 */
  document?: OpenApiDocument | (() => OpenApiDocument | Promise<OpenApiDocument>);
  /** 远程文档地址：服务端拉取后在本服务同源提供（单体模式）。 */
  docUrl?: string;
  /** 多分组模式：配置后提供 swagger-config，界面出现服务切换器。 */
  docs?: ApishowDocEntry[];
  /** 在线调试请求转发目标，例如 "http://127.0.0.1:8080"；未配置时未知路径交给 next()。 */
  upstream?: string;
}

export type NextFunction = (error?: unknown) => void;

export type ApishowMiddleware = (
  req: IncomingMessage,
  res: ServerResponse,
  next?: NextFunction
) => void;
