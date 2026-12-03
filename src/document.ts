import type { ApishowOptions, OpenApiDocument } from "./types.js";

/**
 * 文档格式不符合 OpenAPI 3.x 规范。
 */
export class InvalidDocumentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidDocumentError";
  }
}

/**
 * 解析文档配置，并校验 OpenAPI 版本。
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
    throw new InvalidDocumentError("文档必须是 OpenAPI 3.x 对象");
  }
  return document;
}

function isOpenApi3(value: unknown): value is OpenApiDocument {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const version = (value as OpenApiDocument).openapi;
  return typeof version === "string" && /^3\.\d+(?:\.\d+)?(?:[-+].*)?$/.test(version);
}
