import { describe, expect, it } from "vitest";
import { adoptLegacyScope, scopedKey } from "./scoped-storage";

describe("网关服务作用域", () => {
  it("同前缀不同服务读写互不覆盖，特殊字符安全编码", () => {
    expect(scopedKey("apishow-auth-values", "user service")).toBe("apishow-auth-values:user%20service");
    expect(scopedKey("apishow-auth-values", "a:b")).not.toBe(scopedKey("apishow-auth-values", "a:b:c"));
  });

  it("旧版配置仅迁移到首个服务，不覆盖已有服务数据", () => {
    const values = new Map<string, string>([["apishow-auth-values", "legacy"]]);
    const store = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    };
    adoptLegacyScope(store, "apishow-auth-values", "service-a", "apishow-auth-values");
    adoptLegacyScope(store, "apishow-auth-values", "service-a", "apishow-auth-values");
    expect(values.get(scopedKey("apishow-auth-values", "service-a"))).toBe("legacy");
    expect(values.has(scopedKey("apishow-auth-values", "service-b"))).toBe(false);
    values.set(scopedKey("apishow-auth-values", "service-a"), "service-token");
    adoptLegacyScope(store, "apishow-auth-values", "service-a", "apishow-auth-values");
    expect(values.get(scopedKey("apishow-auth-values", "service-a"))).toBe("service-token");
  });
});
