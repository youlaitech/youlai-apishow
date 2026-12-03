#!/usr/bin/env node
// 发布前校验：ui/ 必须已包含界面构建产物（由 npm run sync-ui 手动同步）。
// 发布不重新构建外部仓库，保证没有 youlai-apidoc 源码的机器也能正常 publish。
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const uiDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "ui");

if (!existsSync(path.join(uiDir, "index.html"))) {
  console.error("缺少 ui/index.html：请先执行 npm run sync-ui 同步界面产物（需要 youlai-apidoc 仓库）。");
  process.exit(1);
}

const assetsDir = path.join(uiDir, "assets");
const hasAssets = existsSync(assetsDir) && readdirSync(assetsDir).some((f) => f.endsWith(".js"));
if (!hasAssets) {
  console.error("缺少 ui/assets/*.js：界面产物不完整，请重新执行 npm run sync-ui。");
  process.exit(1);
}

console.log("ui/ 界面产物校验通过。");
