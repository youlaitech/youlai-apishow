#!/usr/bin/env node
// 方案 A：从 youlai-apidoc 构建前端并复制产物到 ui/。
// ui/ 随包一起发布与提交；APISHOW_REPO 环境变量可指定 youlai-apidoc 仓库路径。
import { execSync } from "node:child_process";
import { cpSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const pkgRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sourceRepo = process.env.APISHOW_REPO ?? path.resolve(pkgRoot, "..", "youlai-apidoc");
const frontendDir = path.join(sourceRepo, "apishow-core", "frontend");
const builtDir = path.join(
  sourceRepo,
  "apishow-core",
  "src",
  "main",
  "resources",
  "META-INF",
  "resources",
  "apishow"
);
const targetDir = path.join(pkgRoot, "ui");

if (!existsSync(frontendDir)) {
  console.error(`未找到前端目录：${frontendDir}`);
  console.error("可通过 APISHOW_REPO 环境变量指定 youlai-apidoc 仓库路径。");
  process.exit(1);
}

if (process.env.APISHOW_SKIP_BUILD !== "1") {
  console.log("构建前端（vue-tsc + vite build）…");
  execSync("pnpm run build", { cwd: frontendDir, stdio: "inherit" });
} else {
  console.log("跳过构建，直接复制现有产物…");
}

if (!existsSync(path.join(builtDir, "index.html"))) {
  console.error(`构建产物缺失：${builtDir}`);
  process.exit(1);
}

// 非破坏式同步：覆盖复制产物；hash 命名保证同名内容一致，旧 hash 残留由提交时 git add -A 处理
cpSync(builtDir, targetDir, { recursive: true, force: true });
console.log(`已同步界面产物到 ui/（来源：${builtDir}）`);
