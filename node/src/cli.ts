#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { InvalidDocumentError, isOpenApi3 } from "./document.js";
import { startApishowServer } from "./server.js";
import type { ApishowDocEntry, ApishowOptions, OpenApiDocument } from "./types.js";

const USAGE = `@apishow/apishow —— OpenAPI 3 接口文档服务

用法：
  apishow --spec <文件|URL> [选项]
  apishow --docs <分组JSON文件> [选项]

选项：
  --spec <路径|URL>    OpenAPI 3 文档（单体模式），JSON 文件或 http(s) 地址
  --docs <文件>        多分组模式：JSON 数组 [{ "name": "用户服务", "url": "http://.../v3/api-docs" }]
  --upstream <URL>     在线调试请求转发目标，例如 http://127.0.0.1:8080
  --port <数字>        监听端口，默认 8788
  --host <地址>        监听地址，默认 127.0.0.1
  --route <路径>       界面挂载路径，默认 /apishow
  -h, --help           显示帮助`;

interface CliArgs {
  spec?: string;
  docs?: string;
  upstream?: string;
  port: number;
  host: string;
  route?: string;
  help?: boolean;
}

function parseArgs(argv: string[]): CliArgs {
  const args: CliArgs = { port: 8788, host: "127.0.0.1" };
  const value = (flag: string, raw?: string): string => {
    if (raw === undefined || raw.startsWith("--")) {
      throw new Error(`参数 ${flag} 缺少取值`);
    }
    return raw;
  };
  for (let i = 0; i < argv.length; i++) {
    switch (argv[i]) {
      case "--spec":
        args.spec = value(argv[i], argv[i + 1]);
        i++;
        break;
      case "--docs":
        args.docs = value(argv[i], argv[i + 1]);
        i++;
        break;
      case "--upstream":
        args.upstream = value(argv[i], argv[i + 1]);
        i++;
        break;
      case "--port": {
        const port = Number(value(argv[i], argv[i + 1]));
        if (!Number.isInteger(port) || port <= 0 || port > 65535) {
          throw new Error(`无效端口：${argv[i + 1]}`);
        }
        args.port = port;
        i++;
        break;
      }
      case "--host":
        args.host = value(argv[i], argv[i + 1]);
        i++;
        break;
      case "--route":
        args.route = value(argv[i], argv[i + 1]);
        i++;
        break;
      case "-h":
      case "--help":
        args.help = true;
        break;
      default:
        throw new Error(`未知参数：${argv[i]}`);
    }
  }
  return args;
}

async function loadSpec(spec: string): Promise<OpenApiDocument> {
  if (/^https?:\/\//i.test(spec)) {
    const response = await fetch(spec, { headers: { accept: "application/json" } });
    if (!response.ok) {
      throw new Error(`拉取文档失败：${response.status} ${spec}`);
    }
    return (await response.json()) as OpenApiDocument;
  }
  return JSON.parse(await readFile(spec, "utf8")) as OpenApiDocument;
}

function assertOpenApi3(document: OpenApiDocument): void {
  if (!isOpenApi3(document)) {
    throw new InvalidDocumentError("文档必须是 OpenAPI 3.x（Swagger 2 与缺失 openapi 字段均不支持）");
  }
}

async function loadDocs(docsFile: string): Promise<ApishowDocEntry[]> {
  const parsed = JSON.parse(await readFile(docsFile, "utf8")) as ApishowDocEntry[];
  if (!Array.isArray(parsed) || !parsed.every((entry) => typeof entry?.name === "string" && typeof entry?.url === "string")) {
    throw new Error("docs 文件必须是 [{ name, url }] 数组");
  }
  return parsed;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(USAGE);
    return;
  }
  if (!args.spec && !args.docs) {
    throw new Error("需要 --spec 或 --docs 指定文档来源（-h 查看用法）");
  }
  const options: ApishowOptions = {};
  if (args.spec) {
    const document = await loadSpec(args.spec);
    assertOpenApi3(document); // 启动即报错，避免起服务后才发现文档不合法
    options.document = document;
  }
  if (args.docs) {
    options.docs = await loadDocs(args.docs);
  }
  if (args.upstream) {
    options.upstream = args.upstream;
  }
  if (args.route) {
    options.route = args.route;
  }
  const { url } = await startApishowServer(options, { port: args.port, host: args.host });
  console.log(`ApiShow 已启动：${url}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
