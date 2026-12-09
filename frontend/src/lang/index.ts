import { watch } from "vue";
import { createI18n } from "vue-i18n";
import { language } from "@/stores/ui";
import en from "./locales/en";
import zhCN from "./locales/zh-CN";

const i18n = createI18n({
  legacy: false,
  locale: language.value,
  fallbackLocale: "zh-CN",
  messages: { "zh-CN": zhCN, en },
});

watch(language, (value) => {
  i18n.global.locale.value = value;
});

export function t(key: string, params: Record<string, string | number> = {}): string {
  return i18n.global.t(key, params);
}

export default i18n;
