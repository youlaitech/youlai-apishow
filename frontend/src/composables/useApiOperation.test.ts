import { describe, expect, it } from "vitest";
import { useApiOperation } from "./useApiOperation";
import { authValues } from "@/stores/auth";
import type { OpenAPIDocument, Operation } from "@/types/openapi";

const doc: OpenAPIDocument = {
  openapi: "3.1.0",
  info: { title: "测试" },
  components: {
    securitySchemes: { Authorization: { type: "apiKey", name: "Authorization", in: "header", scheme: "Bearer" } },
  },
  paths: {},
};

describe("useApiOperation 授权派生", () => {
  it("公开接口不生成授权头", () => {
    authValues.value = { Authorization: "token" };
    const result = useApiOperation({ method: "get", operation: { security: [] } as Operation, doc });
    expect(result.securityNames.value).toEqual([]);
    expect(result.authHeaders.value).toEqual({});
    expect(result.authorizedCount.value).toBe(0);
  });

  it("空白凭据不计为已配置，有效凭据生成 Bearer 请求头", () => {
    authValues.value = { Authorization: " " };
    const source = { method: "get", operation: { security: [{ Authorization: [] }] } as Operation, doc };
    const empty = useApiOperation(source);
    expect(empty.authReady.value).toBe(false);
    authValues.value = { Authorization: "token" };
    expect(empty.authorizedCount.value).toBe(1);
    expect(empty.authReady.value).toBe(true);
    expect(empty.authHeaders.value.Authorization).toBe("Bearer token");
  });
});
