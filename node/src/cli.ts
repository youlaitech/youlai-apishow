#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { InvalidDocumentError, isOpenApi3 } from "./document.js";
import { startApishowServer } from "./server.js";
import type { ApishowDocEntry, ApishowOptions, OpenApiDocument } from "./types.js";

const USAGE = `@apishow/apishow — OpenAPI 3 documentation server

Usage:
  apishow --spec <file|URL> [options]
  apishow --docs <groups.json> [options]

Options:
  --spec <path|URL>    OpenAPI 3 document: JSON file or http(s) URL
  --docs <file>        JSON array of { "name": "service", "url": "http://.../v3/api-docs" }
  --upstream <URL>     Target of live-debug requests, e.g. http://127.0.0.1:8080
  --port <number>      Listen port, default 8788
  --host <address>     Listen address, default 127.0.0.1
  --route <path>       UI mount path, default /apishow
  -v, --version        Print version
  -h, --help           Show this help`;

interface CliArgs {
  spec?: string;
  docs?: string;
  upstream?: string;
  port: number;
  host: string;
  route?: string;
  help?: boolean;
  version?: boolean;
}

function parseCliArgs(argv: string[]): CliArgs {
  const { values } = parseArgs({
    args: argv,
    options: {
      spec: { type: "string" },
      docs: { type: "string" },
      upstream: { type: "string" },
      port: { type: "string" },
      host: { type: "string" },
      route: { type: "string" },
      version: { type: "boolean", short: "v" },
      help: { type: "boolean", short: "h" },
    },
    allowPositionals: false,
  });
  const args: CliArgs = { port: 8788, host: "127.0.0.1" };
  args.spec = values.spec;
  args.docs = values.docs;
  args.upstream = values.upstream;
  args.host = values.host ?? args.host;
  args.route = values.route;
  args.help = values.help;
  args.version = values.version;
  if (values.port !== undefined) {
    const port = Number(values.port);
    if (!Number.isInteger(port) || port <= 0 || port > 65535) {
      throw new Error(`Invalid port: ${values.port}`);
    }
    args.port = port;
  }
  return args;
}

function packageVersion(): string {
  const file = path.join(__dirname, "..", "package.json");
  const pkg = JSON.parse(readFileSync(file, "utf8")) as { version: string };
  return pkg.version;
}

async function loadSpec(spec: string): Promise<OpenApiDocument> {
  if (/^https?:\/\//i.test(spec)) {
    const response = await fetch(spec, { headers: { accept: "application/json" } });
    if (!response.ok) {
      throw new Error(`Failed to fetch document: ${response.status} ${spec}`);
    }
    return (await response.json()) as OpenApiDocument;
  }
  return JSON.parse(await readFile(spec, "utf8")) as OpenApiDocument;
}

function assertOpenApi3(document: OpenApiDocument): void {
  if (!isOpenApi3(document)) {
    throw new InvalidDocumentError("Document must be OpenAPI 3.x (Swagger 2 and missing openapi are not supported)");
  }
}

async function loadDocs(docsFile: string): Promise<ApishowDocEntry[]> {
  const parsed = JSON.parse(await readFile(docsFile, "utf8")) as ApishowDocEntry[];
  if (!Array.isArray(parsed) || !parsed.every((entry) => typeof entry?.name === "string" && typeof entry?.url === "string")) {
    throw new Error("docs file must be an array of { name, url }");
  }
  return parsed;
}

async function main(): Promise<void> {
  const args = parseCliArgs(process.argv.slice(2));
  if (args.help) {
    console.log(USAGE);
    return;
  }
  if (args.version) {
    console.log(packageVersion());
    return;
  }
  if (!args.spec && !args.docs) {
    throw new Error("Specify --spec or --docs to provide a document (see --help)");
  }
  const options: ApishowOptions = {};
  if (args.spec) {
    const document = await loadSpec(args.spec);
    assertOpenApi3(document); // Fail before starting the server when the document is invalid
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
  console.log(`ApiShow started: ${url}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
