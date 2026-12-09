#!/usr/bin/env node
// monorepo 同仓装配：从仓库根 frontend/ 构建前端并复制到本包 ui/。
// ui/ 随包提交与发布；APISHOW_SKIP_BUILD=1 可跳过构建直接复制现有 frontend/dist。
import { execSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const pkgRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const frontendDir = path.resolve(pkgRoot, "..", "frontend");
const distDir = path.join(frontendDir, "dist");
const targetDir = path.join(pkgRoot, "ui");

if (!existsSync(frontendDir)) {
  console.error(`未找到前端目录：${frontendDir}（本包应位于 monorepo 的 node/ 下）`);
  process.exit(1);
}

if (process.env.APISHOW_SKIP_BUILD !== "1") {
  console.log("构建前端（vue-tsc + vite build）…");
  execSync("pnpm run build", { cwd: frontendDir, stdio: "inherit" });
} else {
  console.log("跳过构建，直接复制现有 frontend/dist…");
}

if (!existsSync(path.join(distDir, "index.html"))) {
  console.error(`前端产物缺失：${distDir}，请先构建前端。`);
  process.exit(1);
}

// 清空目标目录，避免旧 hash 资源残留
rmSync(targetDir, { recursive: true, force: true });
mkdirSync(targetDir, { recursive: true });
cpSync(distDir, targetDir, { recursive: true });
console.log(`已同步界面产物到 node/ui/（来源：${distDir}）`);
