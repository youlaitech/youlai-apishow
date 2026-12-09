import type { OpenAPIDocument, Operation, SecurityScheme } from "@/types/openapi";
import { buildAuthHeaders, buildAuthQuery } from "./request";

export type AuthSource = "auth" | "global" | "operation" | "body";
export type HeaderSource = AuthSource | "overridden";

export interface HeaderPreview {
  key: string;
  value: string;
  source: HeaderSource;
  overriddenBy?: Exclude<HeaderSource, "overridden">;
  sensitive: boolean;
}

export interface SecurityOption {
  names: string[];
  configured: boolean;
}

export interface OperationSecurity {
  required: boolean;
  options: SecurityOption[];
  selected: SecurityOption | null;
}

export interface HeaderRow {
  key: string;
  value: string;
  enabled: boolean;
}

const SENSITIVE_HEADER = /^(authorization|proxy-authorization|cookie|set-cookie)$/i;
const SENSITIVE_NAME = /(?:^|[-_])(?:token|secret|password|credential|api[-_]?key)$/i;

/** 授权相关值只用于本地脱敏展示，不进入日志或复制操作。 */
export function isSensitiveHeader(name: string): boolean {
  return SENSITIVE_HEADER.test(name) || SENSITIVE_NAME.test(name);
}

export function maskCredential(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "—";
  const match = trimmed.match(/^(Bearer|Basic)\s+([\s\S]+)$/i);
  const prefix = match ? `${match[1]} ` : "";
  const secret = (match ? match[2] : trimmed).trim();
  if (!secret) return `${prefix}••••`;
  if (secret.length <= 8) return `${prefix}••••••`;
  return `${prefix}${secret.slice(0, 6)}••••••${secret.slice(-4)}`;
}

export function maskQueryCredential(value: string): string {
  const secret = value.trim();
  if (!secret) return "—";
  if (secret.length <= 8) return "••••••";
  return `${secret.slice(0, 6)}••••••${secret.slice(-4)}`;
}

export function displayHeaderValue(key: string, value: string, reveal = false): string {
  if (reveal || !isSensitiveHeader(key)) return value || "—";
  return maskCredential(value);
}

/**
 * OpenAPI security 数组表示 OR，每个 Security Requirement 内的多个名称表示 AND。
 * 显式 [] 表示公开接口；优先选择已有完整凭据的方案，保持原声明顺序。
 */
export function resolveOperationSecurity(
  operation: Operation,
  doc: OpenAPIDocument,
  values: Record<string, string>,
  schemes: Record<string, SecurityScheme>
): OperationSecurity {
  const requirements = operation.security !== undefined ? operation.security : doc.security || [];
  const options = requirements
    .map((requirement) => {
      const names = Object.keys(requirement).filter((name) => !!schemes[name]);
      return { names, configured: names.length > 0 && names.every((name) => !!values[name]?.trim()) };
    })
    .filter((option) => option.names.length > 0);
  return {
    required: requirements.length > 0,
    options,
    selected: options.find((option) => option.configured) || options[0] || null,
  };
}

export function securityNamesForOperation(
  operation: Operation,
  doc: OpenAPIDocument,
  values: Record<string, string>,
  schemes: Record<string, SecurityScheme>
): string[] {
  return resolveOperationSecurity(operation, doc, values, schemes).selected?.names || [];
}

/**
 * 生成最终请求头预览，同时返回可直接用于 axios 的值。
 * 覆盖优先级：请求体 Content-Type → 全局头 → 接口头 → 授权头。
 */
export function buildFinalHeaderPreview(input: {
  contentType?: string;
  globalHeaders: Record<string, string>;
  operationHeaders: HeaderRow[];
  authHeaders: Record<string, string>;
}): { headers: Record<string, string>; previews: HeaderPreview[] } {
  const layers: Array<{ source: AuthSource; headers: Record<string, string> }> = [];
  if (input.contentType) layers.push({ source: "body", headers: { "Content-Type": input.contentType } });
  layers.push({ source: "global", headers: input.globalHeaders });
  const operationHeaders: Record<string, string> = {};
  for (const row of input.operationHeaders) {
    if (row.enabled && row.key.trim() && row.value) operationHeaders[row.key.trim()] = row.value;
  }
  layers.push({ source: "operation", headers: operationHeaders });
  layers.push({ source: "auth", headers: input.authHeaders });

  const previews: HeaderPreview[] = [];
  for (const layer of layers) {
    for (const [key, value] of Object.entries(layer.headers)) {
      const existing = previews.find((item) => item.key.toLowerCase() === key.toLowerCase());
      const item: HeaderPreview = { key, value, source: layer.source, sensitive: isSensitiveHeader(key) };
      if (existing) {
        existing.source = "overridden";
        existing.overriddenBy = layer.source;
      }
      previews.push(item);
    }
  }
  return {
    headers: Object.fromEntries(
      previews.filter((item) => item.source !== "overridden").map((item) => [item.key, item.value])
    ),
    previews,
  };
}

/** 单个全局安全方案的凭据预览；不推断其他接口是否声明此方案。 */
export function credentialPreview(
  name: string,
  scheme: SecurityScheme,
  values: Record<string, string>
): { configured: boolean; value: string; headers: Record<string, string>; query: Record<string, string> } {
  const value = values[name]?.trim() || "";
  const valuesForScheme = value ? { [name]: value } : {};
  return {
    configured: !!value,
    value,
    headers: buildAuthHeaders([name], { [name]: scheme }, valuesForScheme),
    query: buildAuthQuery([name], { [name]: scheme }, valuesForScheme),
  };
}
