import { describe, expect, it } from "vitest";
import { getTokenLifetime } from "./token-lifetime";

function jwt(payload: Record<string, unknown>): string {
  const encode = (value: object) =>
    globalThis.btoa(JSON.stringify(value)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  return `${encode({ alg: "none" })}.${encode(payload)}.signature`;
}

const now = Date.UTC(2026, 11, 2, 8, 0, 0);

describe("令牌生命周期", () => {
  it("有效 JWT 展示到期时间", () => {
    const result = getTokenLifetime(jwt({ exp: now / 1000 + 3600 }), now);
    expect(result.status).toBe("valid");
    expect(result.expiresAt).toBe(now + 3600 * 1000);
    expect(result.text).toContain("有效期至");
  });

  it("5 分钟内到期与已过期分别提示", () => {
    expect(getTokenLifetime(jwt({ exp: now / 1000 + 120 }), now).status).toBe("expiring");
    expect(getTokenLifetime(jwt({ exp: now / 1000 - 1 }), now).status).toBe("expired");
  });

  it("非 JWT、无 exp、非法 payload 均不推断有效期", () => {
    for (const token of ["opaque-token", jwt({ sub: "demo" }), "a.%%%.c"]) {
      const result = getTokenLifetime(token, now);
      expect(result.status).toBe("unknown");
      expect(result.text).toBe("无法确认有效期");
    }
  });

  it("读取 exp 不等于验证签名，原令牌不参与 UI 脱敏展示", () => {
    const token = jwt({ exp: now / 1000 + 3600 });
    expect(getTokenLifetime(`Bearer ${token}`, now).status).toBe("valid");
    expect(getTokenLifetime(token, now).text).not.toContain(token);
  });
});
