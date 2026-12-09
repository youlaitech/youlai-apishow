import { beforeEach, describe, expect, it } from "vitest";
import { loadTokenFetchConfig, saveTokenFetchConfig, type TokenFetchConfig } from "./token-fetch";

const storage = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  },
});

function config(): TokenFetchConfig {
  return {
    endpoint: "/api/v1/auth/login",
    method: "POST",
    contentType: "json",
    tokenPath: "data.accessToken",
    params: [
      { key: "username", value: "demo-user" },
      { key: "password", value: "demo-password" },
      { key: "client_secret", value: "demo-secret" },
      { key: "login_pwd", value: "demo-pwd" },
      { key: "captchaId", value: "preview-captcha-id" },
    ],
    captcha: { enabled: true, endpoint: "/api/v1/auth/captcha", idKey: "captchaId", codeKey: "captchaCode" },
  };
}

describe("令牌登录配置敏感数据边界", () => {
  beforeEach(() => storage.clear());

  it("保存时不写入密码、客户端密钥或令牌", () => {
    saveTokenFetchConfig("Authorization", config());
    const saved = storage.get("apishow-token-fetch-configs") || "";
    expect(saved).toContain("demo-user");
    expect(saved).not.toContain("demo-password");
    expect(saved).not.toContain("demo-secret");
    expect(saved).not.toContain("demo-pwd");
    expect(saved).not.toContain("preview-captcha-id");
  });

  it("读取时清理旧版本已落盘的密码", () => {
    const legacy = config();
    legacy.params.push({ key: "captchaId", value: "legacy-captcha-id" });
    storage.set("apishow-token-fetch-configs", JSON.stringify({ Authorization: legacy }));
    const loaded = loadTokenFetchConfig("Authorization");
    expect(loaded?.params.find((param) => param.key === "password")?.value).toBe("");
    expect(storage.get("apishow-token-fetch-configs")).not.toContain("demo-password");
  });
});
