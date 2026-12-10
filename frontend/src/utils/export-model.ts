import type { OpenAPIDocument, Schema } from "@/types/openapi";
import type { ApiGroup, ApiItem } from "./api-grouping";
import { getMediaTypeExample, pickMediaType } from "@/utils/schema";
import { formatExample } from "./request";
import { language } from "@/stores/ui";
import { t } from "@/lang";

/** 导出的一个字段（参数、请求体字段、响应字段共用） */
export interface ExportField {
  name: string;
  type: string;
  required: boolean;
  description: string;
  example: string;
}

/** 按位置分组的请求参数 */
export interface ExportParamGroup {
  title: string;
  fields: ExportField[];
}

/** 请求体内容 */
export interface ExportBody {
  contentType: string;
  fields: ExportField[];
  example: string;
}

/** 响应定义 */
export interface ExportResponse {
  code: string;
  description: string;
  fields: ExportField[];
  example: string;
}

/** 非 2xx 响应：只留状态码与说明，字段结构统一在文档级的通用响应结构里说明 */
export interface ExportError {
  code: string;
  description: string;
}

/** 单个接口 */
export interface ExportApi {
  method: string;
  path: string;
  url: string;
  summary: string;
  description: string;
  deprecated: boolean;
  params: ExportParamGroup[];
  body?: ExportBody;
  responses: ExportResponse[];
  errors: ExportError[];
}

/** 一个分组（保留二级分组作为小节标题） */
export interface ExportGroup {
  index: string;
  name: string;
  description: string;
  sections: ExportSection[];
}

export interface ExportSection {
  title: string;
  apis: ExportApi[];
}

/** 整份导出文档 */
export interface ExportDocument {
  title: string;
  version: string;
  baseUrl: string;
  generatedAt: string;
  groups: ExportGroup[];
  apiCount: number;
  /** 文档内出现过的非 2xx 状态码与它们共用的字段结构 */
  commonErrors: {
    codes: ExportError[];
    fields: ExportField[];
  };
}

function schemaType(schema: Schema | undefined): string {
  if (!schema) return "-";
  const raw = Array.isArray(schema.type) ? schema.type.filter((t) => t !== "null").join("|") : schema.type;
  if (raw) return schema.format ? `${raw}(${schema.format})` : raw;
  if (schema.$ref) return schema.$ref.split("/").pop() || "object";
  if (schema.oneOf?.length) return "oneOf";
  if (schema.anyOf?.length) return "anyOf";
  if (schema.allOf?.length) return "allOf";
  if (schema.properties) return "object";
  if (schema.items) return "array";
  return "-";
}

/** 只展开一层字段，嵌套结构交由示例表达，避免文档出现多层表格 */
function schemaFields(schema: Schema | undefined, doc: OpenAPIDocument | null): ExportField[] {
  const target = deref(schema, doc);
  if (!target?.properties) return [];
  const required = new Set(target.required || []);
  return Object.entries(target.properties).map(([name, raw]) => {
    const field = deref(raw, doc);
    return {
      name,
      type: schemaType(field),
      required: required.has(name),
      description: field?.description || "",
      example: field?.example === undefined ? "" : formatExample(field.example),
    };
  });
}

function deref(schema: Schema | undefined, doc: OpenAPIDocument | null): Schema | undefined {
  if (!schema) return undefined;
  if (!schema.$ref) return schema;
  const name = schema.$ref.replace("#/components/schemas/", "");
  return doc?.components?.schemas?.[name] || schema;
}

function mediaSchema(op: ApiItem): Schema | undefined {
  const content = op.operation.requestBody?.content;
  if (!content) return undefined;
  const media = content["application/json"] || content[Object.keys(content)[0]];
  return media?.schema;
}

function paramGroups(op: ApiItem, doc: OpenAPIDocument | null): ExportParamGroup[] {
  const params = op.operation.parameters || [];
  const groups: ExportParamGroup[] = [];
  const labels: Array<{ key: "path" | "query" | "header"; title: string }> = [
    { key: "path", title: t("ep.params.path") },
    { key: "query", title: t("ep.params.query") },
    { key: "header", title: t("ep.params.header") },
  ];
  for (const label of labels) {
    const fields = params
      .filter((p) => p.in === label.key)
      .map((p) => {
        const schema = deref(p.schema, doc);
        return {
          name: p.name,
          type: schemaType(schema),
          required: !!p.required,
          description: p.description || "",
          example:
            p.example === undefined
              ? schema?.example === undefined
                ? ""
                : formatExample(schema.example)
              : formatExample(p.example),
        };
      });
    if (fields.length) groups.push({ title: label.title, fields });
  }
  return groups;
}

function joinUrl(baseUrl: string, path: string): string {
  if (!baseUrl) return path;
  const base = baseUrl.endsWith("/") ? baseUrl.slice(0, -1) : baseUrl;
  return `${base}${path.startsWith("/") ? path : `/${path}`}`;
}

function toExportApi(item: ApiItem, doc: OpenAPIDocument | null, baseUrl: string): ExportApi {
  const op = item.operation;
  const jsonContent = op.requestBody?.content?.["application/json"];
  const bodySchema = mediaSchema(item);
  const bodyExample = formatExample(getMediaTypeExample(jsonContent));
  const allResponses = Object.entries(op.responses || {}).map(([code, resp]) => {
    const media = pickMediaType(resp.content);
    const example = formatExample(getMediaTypeExample(media));
    return {
      code,
      description: resp.description || "",
      fields: schemaFields(media?.schema, doc),
      example: example === "{}" || example === "" ? "" : example,
    };
  });
  return {
    method: item.method.toUpperCase(),
    path: item.path,
    url: joinUrl(baseUrl, item.path),
    summary: op.summary || item.path,
    description: op.description || "",
    deprecated: !!op.deprecated,
    params: paramGroups(item, doc),
    body: jsonContent
      ? {
          contentType: "application/json",
          fields: schemaFields(bodySchema, doc),
          example: bodyExample === "{}" ? "" : bodyExample,
        }
      : undefined,
    responses: allResponses.filter((resp) => resp.code.startsWith("2")),
    errors: allResponses
      .filter((resp) => !resp.code.startsWith("2"))
      .map(({ code, description }) => ({ code, description })),
  };
}

/** 汇总非 2xx 响应：状态码去重，字段结构取出现最多的那一份 */
function createErrorCollector(doc: OpenAPIDocument | null) {
  const codes = new Map<string, string>();
  const signatures = new Map<string, { count: number; fields: ExportField[] }>();
  return {
    collect(item: ApiItem) {
      for (const [code, resp] of Object.entries(item.operation.responses || {})) {
        if (code.startsWith("2")) continue;
        if (!codes.has(code)) codes.set(code, resp.description || "");
        const fields = schemaFields(pickMediaType(resp.content)?.schema, doc);
        if (!fields.length) continue;
        const signature = fields.map((f) => `${f.name}:${f.type}`).join("|");
        const known = signatures.get(signature);
        if (known) known.count += 1;
        else signatures.set(signature, { count: 1, fields });
      }
    },
    result() {
      const most = [...signatures.values()].sort((a, b) => b.count - a.count)[0];
      return {
        codes: [...codes.entries()]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([code, description]) => ({ code, description })),
        fields: most?.fields || [],
      };
    },
  };
}

/**
 * 生成接口的唯一标识，用于导出范围匹配
 */
export function apiKey(method: string, path: string): string {
  return `${method.toUpperCase()} ${path}`;
}

export interface ExportScope {
  /** 只导出指定分组的接口；空数组表示全部 */
  tags?: string[];
  /** 只导出指定接口，key 为 `METHOD path` */
  apiKeys?: string[];
}

/**
 * 构建导出的文档模型；范围为空时导出全部接口
 */
export function buildExportDocument(
  doc: OpenAPIDocument,
  groups: ApiGroup[],
  baseUrl: string,
  scope: ExportScope = {}
): ExportDocument {
  const tagSet = new Set(scope.tags || []);
  const apiSet = new Set(scope.apiKeys || []);
  const exportGroups: ExportGroup[] = [];
  const errorCollector = createErrorCollector(doc);
  let apiCount = 0;

  for (const group of groups) {
    if (tagSet.size && !tagSet.has(group.tag)) continue;
    const sections: ExportSection[] = [];
    for (const entry of group.entries) {
      const items = (entry.kind === "api" ? [entry.api] : entry.apis).filter(
        (item) => !apiSet.size || apiSet.has(apiKey(item.method, item.path))
      );
      if (!items.length) continue;
      for (const item of items) errorCollector.collect(item);
      const apis = items.map((item) => toExportApi(item, doc, baseUrl));
      apiCount += apis.length;
      sections.push({ title: entry.kind === "api" ? "" : entry.name, apis });
    }
    if (!sections.length) continue;
    exportGroups.push({
      index: group.index,
      name: group.name,
      description: "",
      sections,
    });
  }

  return {
    title: doc.info?.title || t("app.title"),
    version: doc.info?.version || "",
    baseUrl,
    generatedAt: new Date().toLocaleString(language.value === "en" ? "en-US" : "zh-CN", { hour12: false }),
    groups: exportGroups,
    apiCount,
    commonErrors: errorCollector.result(),
  };
}
