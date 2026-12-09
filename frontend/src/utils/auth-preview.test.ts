import { describe, expect, it } from "vitest";
import type { OpenAPIDocument, Operation, SecurityScheme } from "@/types/openapi";
import {
  buildFinalHeaderPreview,
  credentialPreview,
  displayHeaderValue,
  maskCredential,
  resolveOperationSecurity,
} from "./auth-preview";

const bearer: SecurityScheme = { type: "http", scheme: "bearer" };
const apiKey: SecurityScheme = { type: "apiKey", name: "X-Api-Key", in: "header" };
const queryKey: SecurityScheme = { type: "apiKey", name: "access_token", in: "query" };
const schemes = { bearer, apiKey, queryKey };
const doc = { openapi: "3.1.0", info: { title: "test" }, security: [{ bearer: [] }] } as OpenAPIDocument;
const operation = (security?: Operation["security"]): Operation => ({ security });

describe("授权状态与敏感值展示", () => {
  it("Bearer 与原始凭据均脱敏，短值不泄露完整内容", () => {
    expect(maskCredential("Bearer eyJhbGciOiJIUzI1NiJ9.secret-value")).toBe("Bearer eyJhbG••••••alue");
    expect(maskCredential("abcd")).toBe("••••••");
    expect(maskCredential("Bearer abcd")).toBe("Bearer ••••••");
    expect(displayHeaderValue("Authorization", "Bearer top-secret-token")).not.toContain("top-secret-token");
    expect(displayHeaderValue("X-Tenant-Id", "1001")).toBe("1001");
    expect(displayHeaderValue("X-Credential-Type", "service")).toBe("service");
    expect(displayHeaderValue("X-Access-Token", "secret-value")).not.toContain("secret-value");
  });

  it("显式空 security 为公开接口", () => {
    const result = resolveOperationSecurity(operation([]), doc, { bearer: "token" }, schemes);
    expect(result.required).toBe(false);
    expect(result.selected).toBeNull();
  });

  it("多个 security requirement 按 OR 选择第一个完整配置的方案", () => {
    const result = resolveOperationSecurity(
      operation([{ bearer: [], queryKey: [] }, { apiKey: [] }]),
      doc,
      { bearer: "token", queryKey: "query-token", apiKey: "key" },
      schemes
    );
    expect(result.selected?.names).toEqual(["bearer", "queryKey"]);
    expect(result.selected?.configured).toBe(true);
  });

  it("没有完整凭据时保留首个待配置方案", () => {
    const result = resolveOperationSecurity(operation([{ bearer: [] }, { apiKey: [] }]), doc, {}, schemes);
    expect(result.selected?.names).toEqual(["bearer"]);
    expect(result.selected?.configured).toBe(false);
  });

  it("query 型 apiKey 不会伪装成请求头", () => {
    const preview = credentialPreview("queryKey", queryKey, { queryKey: "token" });
    expect(preview.headers).toEqual({});
    expect(preview.query).toEqual({ access_token: "token" });
  });
});

describe("最终请求头预览与发送值", () => {
  it("按 body → global → operation → auth 覆盖，预览只将最终项标为生效", () => {
    const result = buildFinalHeaderPreview({
      contentType: "application/json",
      globalHeaders: { "X-Tenant-Id": "global", Authorization: "custom" },
      operationHeaders: [{ key: "X-Tenant-Id", value: "operation", enabled: true }],
      authHeaders: { Authorization: "Bearer token" },
    });
    expect(result.headers).toEqual({
      "Content-Type": "application/json",
      "X-Tenant-Id": "operation",
      Authorization: "Bearer token",
    });
    expect(result.previews.find((item) => item.key === "X-Tenant-Id" && item.value === "global")?.source).toBe(
      "overridden"
    );
    expect(result.previews.find((item) => item.key === "Authorization" && item.source === "auth")?.value).toBe(
      "Bearer token"
    );
    expect(result.previews.filter((item) => item.source !== "overridden")).toHaveLength(3);
  });

  it("同名请求头不区分大小写，最终只发送一个值", () => {
    const result = buildFinalHeaderPreview({
      globalHeaders: { "x-tenant-id": "global" },
      operationHeaders: [{ key: "X-Tenant-Id", value: "operation", enabled: true }],
      authHeaders: {},
    });
    expect(result.headers).toEqual({ "X-Tenant-Id": "operation" });
    expect(result.previews.find((item) => item.value === "global")?.source).toBe("overridden");
  });

  it("禁用接口请求头不参与最终值，空值保持原有发送规则", () => {
    const result = buildFinalHeaderPreview({
      globalHeaders: {},
      operationHeaders: [
        { key: "X-Disabled", value: "value", enabled: false },
        { key: "X-Empty", value: "", enabled: true },
      ],
      authHeaders: {},
    });
    expect(result.headers).toEqual({});
    expect(result.previews).toEqual([]);
  });
});
