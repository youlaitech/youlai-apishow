import { readFileSync } from "node:fs";
import path from "node:path";
import type { ApishowRuntimeConfig } from "./types.js";

function getUiDirectory(): string {
  return path.resolve(__dirname, "..", "ui");
}

/**
 * 读取界面静态文件。
 */
export function readUiFile(name: string): string {
  const directory = getUiDirectory();
  const resolved = path.resolve(directory, name);
  if (!resolved.startsWith(directory + path.sep)) {
    throw new Error("非法界面资源路径");
  }
  return readFileSync(resolved, "utf8");
}

/**
 * 生成注入运行时配置的页面。
 */
export function renderIndex(config: ApishowRuntimeConfig): string {
  const html = readUiFile("index.html");
  const placeholder = "<!-- APISHOW_CONFIG -->";
  if (!html.includes(placeholder)) {
    throw new Error("界面模板缺少配置占位符");
  }
  const script = `<script>window.__APISHOW_CONFIG__ = ${serialize(config)};</script>`;
  return html.replace(placeholder, script);
}

function serialize(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}
