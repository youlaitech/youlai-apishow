import axios from "axios";
import SwaggerParser from "@apidevtools/swagger-parser";
import type { OpenAPIDocument } from "@/types/openapi";
import { t } from "@/lang";

// SpringDoc 默认端点，可通过环境变量覆盖
const API_DOCS_PATH = (import.meta.env.VITE_API_DOCS_PATH as string) || "/v3/api-docs";

interface LoadedDocument {
  doc: OpenAPIDocument;
}

/**
 * 校验文档协议版本：仅接受 OpenAPI 3.x
 */
function checkVersion(doc: OpenAPIDocument): void {
  const version = String(doc?.openapi ?? "");
  const [major, minor] = version.split(".").map((part) => Number.parseInt(part, 10));
  if (major === 3 && [0, 1, 2].includes(minor)) return;
  if (major === 2 || major === 1) {
    throw new Error(t("api.swagger2", { version }));
  }
  throw new Error(t("api.unknownVersion", { version: version || t("api.missingOpenapi") }));
}

/**
 * 请求并解析 OpenAPI JSON 文档：$ref 内联（循环引用保留 $ref）、版本校验
 */
async function loadDocument(url: string): Promise<LoadedDocument> {
  const res = await axios.get(url, { validateStatus: () => true });
  if (res.status >= 400) {
    throw new Error(t("api.httpError", { status: res.status }));
  }
  checkVersion(res.data);
  let doc: OpenAPIDocument;
  try {
    // 循环引用以 $ref 原样保留（circular: ignore），由渲染层处理，避免展开死循环
    doc = (await SwaggerParser.dereference(res.data, {
      dereference: { circular: "ignore" },
    })) as OpenAPIDocument;
  } catch (error) {
    // 解析器尚未声明支持 3.2，保留原文档，未内联的 $ref 由渲染层解析
    if (String(res.data?.openapi || "").startsWith("3.2")) {
      doc = res.data;
    } else {
      throw error;
    }
  }
  return { doc };
}

/**
 * 请求单体应用的 OpenAPI 文档
 */
export function fetchOpenApiDoc(): Promise<LoadedDocument> {
  return loadDocument(API_DOCS_PATH);
}

/**
 * 网关场景：请求指定服务的 OpenAPI 文档
 */
export function fetchServiceDoc(service: string): Promise<LoadedDocument> {
  return loadDocument(`${API_DOCS_PATH}/${encodeURIComponent(service)}`);
}
