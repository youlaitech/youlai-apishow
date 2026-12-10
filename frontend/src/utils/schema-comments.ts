import type { OpenAPIDocument, Schema } from "@/types/openapi";
import { resolveRef } from "@/utils/schema";

/** 请求体当前层级字段名 → 字段说明；仅用于视图展示，不进入 JSON 文档 */
export type SchemaCommentMap = Record<string, string>;

function normalizeDescription(text: string | undefined): string {
  return (text || "").replace(/\s+/g, " ").trim();
}

/**
 * 收集请求体当前层级的字段说明，兼容 $ref 与 allOf 合并。
 * 嵌套字段暂不按键名扁平混入，避免不同层级的同名字段误匹配。
 */
export function getSchemaCommentMap(schema: Schema | undefined, doc: OpenAPIDocument): SchemaCommentMap {
  const comments: SchemaCommentMap = {};
  collectSchemaComments(schema, doc, new Set<string>(), comments);
  return comments;
}

function collectSchemaComments(
  schema: Schema | undefined,
  doc: OpenAPIDocument,
  seen: Set<string>,
  comments: SchemaCommentMap
): void {
  if (!schema) return;
  let target = schema;
  if (schema.$ref) {
    if (seen.has(schema.$ref)) return;
    const resolved = resolveRef(schema.$ref, doc);
    if (!resolved) return;
    seen = new Set(seen);
    seen.add(schema.$ref);
    target = resolved;
  }

  for (const part of target.allOf || []) {
    collectSchemaComments(part, doc, seen, comments);
  }
  for (const [name, property] of Object.entries(target.properties || {})) {
    const resolved = property.$ref ? resolveRef(property.$ref, doc) : undefined;
    const description = normalizeDescription(property.description || resolved?.description);
    if (description) comments[name] = description;
  }
}

/** 收集响应 data 对象的字段说明，兼容外层 code/msg/data 包装与直接返回结构 */
export function getResponseCommentMap(schema: Schema | undefined, doc: OpenAPIDocument): SchemaCommentMap {
  if (!schema) return {};
  let target = schema;
  if (schema.$ref) {
    const resolved = resolveRef(schema.$ref, doc);
    if (resolved) target = resolved;
  }
  for (const part of target.allOf || []) {
    const nested = getResponseCommentMap(part, doc);
    if (Object.keys(nested).length) return nested;
  }
  const data = target.properties?.data;
  if (data) {
    const comments = getSchemaCommentMap(data, doc);
    if (Object.keys(comments).length) return comments;
  }
  return getSchemaCommentMap(target, doc);
}

/** 从指定缩进层级的格式化 JSON 中解析对象属性名；数组值与普通文本返回 null */
export function jsonLinePropertyKey(line: string, indent = 2): string | null {
  const match = line.match(new RegExp(`^ {${indent}}("(?:\\\\.|[^"\\\\])*")\\s*:`));
  if (!match) return null;
  try {
    return JSON.parse(match[1]) as string;
  } catch {
    return null;
  }
}
