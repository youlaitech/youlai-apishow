import { afterEach, describe, expect, it } from "vitest";
import i18n from "./index";
import en from "./locales/en";
import zhCN from "./locales/zh-CN";

type Messages = Record<string, unknown>;

function flatten(messages: Messages, prefix = ""): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(messages)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") out[path] = value;
    else Object.assign(out, flatten(value as Messages, path));
  }
  return out;
}

function placeholders(message: string): string[] {
  const names = new Set([...message.matchAll(/\{(\w+)\}/g)].map((match) => match[1]));
  return [...names].sort();
}

describe("locale messages", () => {
  const zh = flatten(zhCN as Messages);
  const translations = flatten(en as Messages);

  it("中英文键集合一致", () => {
    expect(Object.keys(translations).sort()).toEqual(Object.keys(zh).sort());
  });

  it("同一键的插值占位符一致", () => {
    const mismatched = Object.keys(zh).filter((key) => {
      const target = translations[key];
      if (target === undefined) return false;
      return placeholders(zh[key]).join() !== placeholders(target).join();
    });
    expect(mismatched).toEqual([]);
  });

  describe("英文数量文案", () => {
    afterEach(() => {
      i18n.global.locale.value = "zh-CN";
    });

    it("按数量选择单复数", () => {
      i18n.global.locale.value = "en";
      expect(i18n.global.t("ep.params.count", { count: 1 }, 1)).toBe("1 parameter");
      expect(i18n.global.t("ep.params.count", { count: 2 }, 2)).toBe("2 parameters");
    });
  });
});
