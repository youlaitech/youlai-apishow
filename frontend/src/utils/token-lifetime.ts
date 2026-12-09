import { t } from "@/lang";

export type TokenLifetimeStatus = "valid" | "expiring" | "expired" | "unknown";

export interface TokenLifetime {
  status: TokenLifetimeStatus;
  expiresAt: number | null;
  text: string;
}

/** 只读取 JWT payload 的 exp；不声称已验证签名，也不推断其他令牌格式的有效期。 */
export function getTokenLifetime(value: string, now = Date.now()): TokenLifetime {
  const token = value.trim().replace(/^Bearer\s+/i, "");
  const parts = token.split(".");
  if (parts.length !== 3) return { status: "unknown", expiresAt: null, text: t("token.unknownLifetime") };
  try {
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const payload = JSON.parse(decodeBase64Utf8(base64)) as { exp?: unknown };
    if (typeof payload.exp !== "number" || !Number.isFinite(payload.exp) || payload.exp <= 0) {
      return { status: "unknown", expiresAt: null, text: t("token.unknownLifetime") };
    }
    const expiresAt = payload.exp * 1000;
    if (expiresAt <= now) return { status: "expired", expiresAt, text: t("token.expiredLifetime") };
    if (expiresAt - now <= 5 * 60 * 1000) return { status: "expiring", expiresAt, text: t("token.expiringLifetime") };
    return { status: "valid", expiresAt, text: t("token.validUntil", { time: formatLocalTime(expiresAt) }) };
  } catch {
    return { status: "unknown", expiresAt: null, text: t("token.unknownLifetime") };
  }
}

function decodeBase64Utf8(base64: string): string {
  const normalized = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  const binary = globalThis.atob(normalized);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function formatLocalTime(timestamp: number): string {
  const date = new Date(timestamp);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
