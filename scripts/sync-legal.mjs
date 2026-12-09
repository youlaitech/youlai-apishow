#!/usr/bin/env node
// 许可与第三方声明以仓库根目录为准，复制到各发布产物目录。
import { copyFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const names = ["LICENSE", "NOTICE", "THIRD-PARTY-NOTICES"];
const targets = [
  path.join(root, "node"),
  ...["apishow-core", "apishow-spring-boot-starter", "apishow-gateway-spring-boot-starter"].map((module) =>
    path.join(root, "java", module, "src/main/resources/META-INF")
  ),
];

for (const dir of targets) {
  mkdirSync(dir, { recursive: true });
  for (const name of names) {
    copyFileSync(path.join(root, name), path.join(dir, name));
  }
}

console.log(`已同步 ${names.length} 份许可文件到 ${targets.length} 个目录`);
