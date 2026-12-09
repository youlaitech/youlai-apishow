import { beforeEach, describe, expect, it } from "vitest";
import { authValues, clearAuthValues, reloadAuthValues, setAuthValue } from "./auth";
import { credentialOrigins, reloadCredentialOrigins, setCredentialOrigin } from "./auth-origin";
import { globalBaseUrl, reloadBaseUrl, setGlobalBaseUrl } from "./ui";
import { storageScope } from "./scope";

const local = new Map<string, string>();
const session = new Map<string, string>();
function storage(map: Map<string, string>) {
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => map.set(key, value),
    removeItem: (key: string) => map.delete(key),
  };
}
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage(local) });
Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: storage(session) });
Object.defineProperty(globalThis, "window", {
  configurable: true,
  value: { location: { origin: "https://example.test" }, matchMedia: () => ({ matches: false }) },
});

describe("服务切换时重新加载独立状态", () => {
  beforeEach(() => {
    local.clear();
    session.clear();
    storageScope.value = "";
    clearAuthValues();
    setGlobalBaseUrl("");
    credentialOrigins.value = {};
  });

  it("授权、来源与 Base URL 均随服务隔离", () => {
    storageScope.value = "service-a";
    reloadAuthValues();
    reloadBaseUrl();
    reloadCredentialOrigins();
    setAuthValue("Authorization", "token-a");
    setCredentialOrigin("Authorization", "auto");
    setGlobalBaseUrl("https://a.example.test");

    storageScope.value = "service-b";
    reloadAuthValues();
    reloadBaseUrl();
    reloadCredentialOrigins();
    expect(authValues.value).toEqual({});
    expect(credentialOrigins.value).toEqual({});
    expect(globalBaseUrl.value).toBe("");
    setAuthValue("Authorization", "token-b");
    setGlobalBaseUrl("https://b.example.test");

    storageScope.value = "service-a";
    reloadAuthValues();
    reloadBaseUrl();
    reloadCredentialOrigins();
    expect(authValues.value.Authorization).toBe("token-a");
    expect(credentialOrigins.value.Authorization).toBe("auto");
    expect(globalBaseUrl.value).toBe("https://a.example.test");
  });
});
