import { ref } from "vue";
import { scopedKey } from "@/utils/scoped-storage";
import { storageScope } from "./scope";

const STORAGE_KEY = "apishow-auth-origins";
const originStorageKey = () => (storageScope.value ? scopedKey(STORAGE_KEY, storageScope.value) : STORAGE_KEY);
export type CredentialOrigin = "auto" | "manual";

function normalizeOrigin(value: unknown): CredentialOrigin | null {
  if (value === "auto" || value === "manual") return value;
  if (value === "自动获取") return "auto";
  if (value === "手动填写") return "manual";
  return null;
}

function load(): Record<string, CredentialOrigin> {
  try {
    const raw = JSON.parse(localStorage.getItem(originStorageKey()) || "{}");
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    const origins: Record<string, CredentialOrigin> = {};
    for (const [name, value] of Object.entries(raw)) {
      const origin = normalizeOrigin(value);
      if (origin) origins[name] = origin;
    }
    return origins;
  } catch {
    return {};
  }
}

export const credentialOrigins = ref<Record<string, CredentialOrigin>>(load());

function persist() {
  try {
    localStorage.setItem(originStorageKey(), JSON.stringify(credentialOrigins.value));
  } catch {
    // 存储不可用时仅保留当前页面中的来源标记
  }
}

export function reloadCredentialOrigins() {
  credentialOrigins.value = load();
}

export function setCredentialOrigin(name: string, origin: CredentialOrigin) {
  credentialOrigins.value[name] = origin;
  persist();
}

export function clearCredentialOrigins() {
  credentialOrigins.value = {};
  try {
    localStorage.removeItem(originStorageKey());
  } catch {
    // 忽略存储异常
  }
}
