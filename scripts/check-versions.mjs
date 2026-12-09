#!/usr/bin/env node
// 校验 Java 父 POM 与各模块版本一致。
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const poms = [
  "java/pom.xml",
  "java/apishow-dependencies/pom.xml",
  "java/apishow-core/pom.xml",
  "java/apishow-spring-boot-starter/pom.xml",
  "java/apishow-gateway-spring-boot-starter/pom.xml",
];

function readVersions(xml) {
  const parent = xml.match(/<parent>([\s\S]*?)<\/parent>/)?.[1];
  const parentVersion = parent?.match(/<version>([^<]+)<\/version>/)?.[1];
  const afterParent = parent ? xml.split("</parent>")[1] : xml;
  const head = afterParent.split(/<(?:dependencies|build|properties)\b/)[0];
  const ownVersion = head.match(/<version>([^<]+)<\/version>/)?.[1];
  return { parentVersion, ownVersion };
}

const parsed = poms.map((pom) => [pom, readVersions(readFileSync(path.join(root, pom), "utf8"))]);
const expected = parsed[0][1].ownVersion;
if (!expected || expected.includes("${")) {
  console.error("父 POM 版本无法解析");
  process.exit(1);
}

const mismatched = parsed.filter(([, { parentVersion, ownVersion }]) => {
  const effective = ownVersion ?? parentVersion;
  return effective !== expected || ownVersion?.includes("${") || parentVersion?.includes("${");
});
if (mismatched.length) {
  console.error("版本不一致：", mismatched.map(([pom]) => pom).join(", "));
  process.exit(1);
}

console.log(`Java 模块版本一致：${expected}`);
