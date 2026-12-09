import type { ApishowOptions, OpenApiDocument } from "./types.js";

/**
 * 文档格式不符合 OpenAPI 3.x 规范
 */
export class InvalidDocumentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidDocumentError";
  }
}

/**
 * 校验是否为 OpenAPI 3.x 文档（Swagger 2 与缺失 openapi 字段均不通过）
 */
export function isOpenApi3(value: unknown): value is OpenApiDocument {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const version = (value as OpenApiDocument).openapi;
  return typeof version === "string" && /^3\.\d+(?:\.\d+)?(?:[-+].*)?$/.test(version);
}

/**
 * 解析并校验 document 选项（对象或异步工厂）
 */
export async function resolveDocument(
  options: ApishowOptions
): Promise<OpenApiDocument | undefined> {
  const source = options.document;
  if (!source) {
    return undefined;
  }
  const document = typeof source === "function" ? await source() : source;
  if (!isOpenApi3(document)) {
    throw new InvalidDocumentError("Document must be an OpenAPI 3.x object");
  }
  return document;
}
