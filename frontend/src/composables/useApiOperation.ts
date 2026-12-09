import { computed } from "vue";
import type { Reactive } from "vue";
import type { OpenAPIDocument, Operation, Schema } from "@/types/openapi";
import { getSchemaType, getSchemaExample, getMediaTypeExample } from "@/utils/schema";
import { authValues } from "@/stores/auth";
import { buildAuthHeaders, buildAuthQuery } from "@/utils/request";
import { securityNamesForOperation } from "@/utils/auth-preview";
import { getTokenLifetime } from "@/utils/token-lifetime";

/**
 * 接口参数信息
 */
export interface ParamInfo {
  /** 所在位置：path / query / header / cookie */
  in: string;
  name: string;
  required: boolean;
  description: string;
  type: string;
  example: unknown;
}

interface ApiOperationSource {
  method: string;
  operation: Operation;
  doc: OpenAPIDocument;
}

/**
 * 从接口文档派生参数、请求体与授权数据，供文档视图和调试抽屉共用
 */
export function useApiOperation(props: Reactive<ApiOperationSource>) {
  const params = computed<ParamInfo[]>(() =>
    (props.operation.parameters || []).map((p) => ({
      name: p.name,
      in: p.in,
      // 路径参数天然必填，不依赖文档是否正确标注 required
      required: p.in === "path" || !!p.required,
      description: p.description || "",
      type: p.schema ? getSchemaType(p.schema, props.doc) : "string",
      example: p.example ?? getSchemaExample(p.schema) ?? "",
    }))
  );

  const pathParams = computed(() => params.value.filter((p) => p.in === "path"));
  const queryParams = computed(() => params.value.filter((p) => p.in === "query"));
  const headerParams = computed(() => params.value.filter((p) => p.in === "header"));
  // 浏览器禁止脚本设置 Cookie 请求头，cookie 参数仅展示
  const cookieParams = computed(() => params.value.filter((p) => p.in === "cookie"));

  const requestBody = computed(() => {
    const rb = props.operation.requestBody;
    const json = rb?.content?.["application/json"];
    if (!json?.schema) return null;
    return {
      required: rb?.required || false,
      description: rb?.description || "",
      schema: json.schema as Schema,
      example: getMediaTypeExample(json),
    };
  });

  const hasBody = computed(() => !!requestBody.value && !["get", "head"].includes(props.method));

  const securityNames = computed(() =>
    securityNamesForOperation(props.operation, props.doc, authValues.value, securitySchemes.value)
  );
  const securitySchemes = computed(() => props.doc.components?.securitySchemes || {});
  const authHeaders = computed(() => buildAuthHeaders(securityNames.value, securitySchemes.value, authValues.value));
  const authQuery = computed(() => buildAuthQuery(securityNames.value, securitySchemes.value, authValues.value));
  const authorizedCount = computed(() => securityNames.value.filter((name) => authValues.value[name]?.trim()).length);
  const authReady = computed(
    () => securityNames.value.length > 0 && authorizedCount.value === securityNames.value.length
  );
  const authExpired = computed(() =>
    securityNames.value.some((name) => getTokenLifetime(authValues.value[name] || "").status === "expired")
  );

  return {
    params,
    pathParams,
    queryParams,
    headerParams,
    cookieParams,
    requestBody,
    hasBody,
    securityNames,
    securitySchemes,
    authHeaders,
    authQuery,
    authorizedCount,
    authReady,
    authExpired,
  };
}
