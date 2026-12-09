/**
 * 全局 UI 偏好：主题（亮/暗）与全局 Base URL
 *
 * 主题写入 localStorage 并同步 <html> 的 dark class；
 * Base URL 为空时回退到文档 servers[0] 或当前站点。
 */
import { ref, watch } from "vue";
import { getScopedItem, setScopedItem, removeScopedItem } from "./scope";

export type Language = "zh-CN" | "en";

const THEME_KEY = "apishow-theme";
const BASEURL_KEY = "apishow-base-url";
const LANGUAGE_KEY = "apishow-language";

function loadTheme(): "light" | "dark" {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === "light" || saved === "dark") return saved;
  } catch {
    // ignore
  }
  if (typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: dark)").matches) {
    return "dark";
  }
  return "light";
}

function loadLanguage(): Language {
  try {
    const saved = localStorage.getItem(LANGUAGE_KEY);
    if (saved === "zh-CN" || saved === "en") return saved;
  } catch {
    // ignore
  }
  return "zh-CN";
}

export const language = ref<Language>(loadLanguage());

export function setLanguage(value: Language) {
  language.value = value;
}

export function applyLanguage() {
  if (typeof document === "undefined") return;
  document.documentElement.lang = language.value;
}

export const theme = ref<"light" | "dark">(loadTheme());

export function applyTheme() {
  if (typeof document === "undefined") return;
  document.documentElement.classList.toggle("dark", theme.value === "dark");
}

export function toggleTheme() {
  theme.value = theme.value === "dark" ? "light" : "dark";
}

watch(theme, (val) => {
  try {
    localStorage.setItem(THEME_KEY, val);
  } catch {
    // ignore
  }
  applyTheme();
});

watch(language, (val) => {
  try {
    localStorage.setItem(LANGUAGE_KEY, val);
  } catch {
    // ignore
  }
  applyLanguage();
});

function loadBaseUrl(): string {
  return getScopedItem(BASEURL_KEY) || "";
}

/** 全局 Base URL 覆盖；空串表示自动（文档 servers[0] / 当前站点） */
export const globalBaseUrl = ref<string>(loadBaseUrl());

export function setGlobalBaseUrl(value: string) {
  globalBaseUrl.value = value.trim().replace(/\/$/, "");
  if (globalBaseUrl.value) setScopedItem(BASEURL_KEY, globalBaseUrl.value);
  else removeScopedItem(BASEURL_KEY);
}

/** 网关切换服务后读取该服务的 Base URL。 */
export function reloadBaseUrl() {
  globalBaseUrl.value = loadBaseUrl();
}
