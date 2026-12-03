import type { IncomingMessage, ServerResponse } from "node:http";

/**
 * OpenAPI 3 文档。
 */
export interface OpenApiDocument {
  openapi?: string;
  info?: Record<string, unknown>;
  servers?: Array<{ url?: string; description?: string }>;
  paths?: Record<string, Record<string, unknown>>;
  components?: Record<string, unknown>;
  [key: string]: unknown;
}

/**
 * 文档界面挂载选项。
 */
export interface ApishowOptions {
  route?: string;
  docUrl?: string;
  document?: OpenApiDocument | (() => OpenApiDocument | Promise<OpenApiDocument>);
  title?: string;
  theme?: "light" | "dark";
}

/**
 * 注入页面的运行时配置。
 */
export interface ApishowRuntimeConfig {
  docUrl: string;
  title: string;
  theme: "light" | "dark";
}

export type NextFunction = (error?: unknown) => void;

export type ApishowMiddleware = (
  req: IncomingMessage,
  res: ServerResponse,
  next?: NextFunction
) => void;
