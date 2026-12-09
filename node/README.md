# @apishow/apishow

[![npm](https://img.shields.io/npm/v/@apishow/apishow)](https://www.npmjs.com/package/@apishow/apishow)
[![license](https://img.shields.io/npm/l/@apishow/apishow)](./LICENSE)

**English** | [简体中文](./README.zh-CN.md)

Zero-dependency OpenAPI 3 documentation UI for Node.js: Connect middleware, raw handler and CLI, with live debugging. Part of [ApiShow](../README.md).

## Screenshots

| Light | Dark |
| --- | --- |
| ![Light theme](https://raw.githubusercontent.com/youlaitech/youlai-apishow/master/docs/screenshots/apishow-light.png) | ![Dark theme](https://raw.githubusercontent.com/youlaitech/youlai-apishow/master/docs/screenshots/apishow-dark.png) |

## Requirements

Node.js 22+.

## Install

```bash
npm install @apishow/apishow
```

## CLI

```bash
npx @apishow/apishow --spec ./openapi.json --upstream http://127.0.0.1:8080
# the CLI serves the UI on 8788 and forwards debug requests to the backend on 8080
# → http://127.0.0.1:8788/apishow/
```

| Flag | Default | Description |
| --- | --- | --- |
| `--spec <path\|URL>` | — | OpenAPI 3 document: JSON file or http(s) URL |
| `--docs <file>` | — | Multi-group mode: JSON array of `{ name, url }` |
| `--upstream <URL>` | — | Target of live-debug requests |
| `--port <number>` | `8788` | Listen port |
| `--host <address>` | `127.0.0.1` | Listen address |
| `--route <path>` | `/apishow` | UI mount path |
| `-v`, `--version` | — | Print version |
| `-h`, `--help` | — | Usage |

`--spec` or `--docs` is required, and the document is validated before the server starts.

## Middleware

Mount at the root path so the layout matches springdoc: UI at `/apishow/`, document at `/v3/api-docs`.

```js
import express from "express";
import { apishow } from "@apishow/apishow";

const app = express();

app.use(apishow({
  document: openApiDocument,
  upstream: "http://127.0.0.1:8080",
}));

app.listen(3000);
```

Documents from `docUrl` and `docs` are fetched server-side and served same-origin, so the browser never makes a cross-origin request.

### NestJS

```ts
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import { apishow, type OpenApiDocument } from "@apishow/apishow";

const document = SwaggerModule.createDocument(app, new DocumentBuilder().setTitle("My API").build());

app.getHttpAdapter().getInstance().use(
  apishow({ document: document as unknown as OpenApiDocument, entry: "/doc.html" })
);
```

Add this after `SwaggerModule.createDocument` and before `app.listen`. The middleware is mounted on the Express instance, so `setGlobalPrefix()` does not change these paths.

### Fastify

```ts
import { createApishowHandler } from "@apishow/apishow";

const handler = createApishowHandler({ docUrl: "/v3/api-docs" });

fastify.route({
  method: ["GET", "HEAD"],
  url: "/*",
  handler: (request, reply) => {
    reply.hijack();
    handler(request.raw, reply.raw);
  },
});
```

### Plain `http`

```js
import http from "node:http";
import { createApishowHandler } from "@apishow/apishow";

const handler = createApishowHandler({ docUrl: "http://127.0.0.1:8080/v3/api-docs" });

http.createServer((req, res) => handler(req, res)).listen(3000);
```

### Standalone server

```js
import { startApishowServer } from "@apishow/apishow";

const { url } = await startApishowServer(
  { docUrl: "http://127.0.0.1:8080/v3/api-docs", upstream: "http://127.0.0.1:8080" },
  { port: 8788 }
);
console.log(url); // http://127.0.0.1:8788/apishow/
```

### Multi-group

```js
app.use(apishow({
  docs: [
    { name: "User Service", url: "http://user-service:8080/v3/api-docs" },
    { name: "Order Service", url: "http://order-service:8080/v3/api-docs" },
  ],
  upstream: "http://127.0.0.1:8080",
}));
```

A `swagger-config` endpoint is generated and the UI shows a service switcher.

## Options

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `document` | `OpenApiDocument \| () => OpenApiDocument \| Promise<OpenApiDocument>` | — | Inline document or factory; takes precedence over `docUrl` |
| `docUrl` | `string` | — | Remote document URL, fetched server-side |
| `docs` | `ApishowDocEntry[]` | — | Multi-group mode; enables `swagger-config` and the service switcher |
| `upstream` | `string` | — | Target of live-debug requests; without it unknown paths fall through to `next()` |
| `entry` | `string` | — | UI entry path such as `/doc.html`; `/doc.html`, `route` and its directory redirect to it |
| `route` | `string` | `/apishow` | UI asset path |
| `docsPath` | `string` | `/v3/api-docs` | Document endpoint path |

Provide exactly one document source: `document`, `docUrl` or `docs`. `ApishowDocEntry` is `{ name: string; url: string }`; `url` is absolute, or starts with `/` when `upstream` is configured.

## Endpoints

| Path | Description |
| --- | --- |
| `entry` or `route/` | UI page |
| `route/**` | UI assets |
| `docsPath` | Document |
| `docsPath/swagger-config` | Group list; 404 without `docs` |
| `docsPath/<name>` | Document of one group |

UI paths accept GET and HEAD only and answer 405 otherwise. Every other path goes to `upstream` when configured, otherwise to `next()`; `createApishowHandler` answers 404.

## API

```ts
// Connect-style middleware — Express, NestJS
function apishow(options?: ApishowOptions): ApishowMiddleware;

// Raw (req, res) handler — Fastify, plain http
function createApishowHandler(options?: ApishowOptions): (req: IncomingMessage, res: ServerResponse) => void;

// Standalone server
function createApishowServer(options?: ApishowOptions): http.Server;
function startApishowServer(options?: ApishowOptions, listen?: ApishowListenOptions): Promise<ApishowServer>;

// Thrown when a document is not OpenAPI 3
class InvalidDocumentError extends Error {}
```

Exported types: `ApishowOptions`, `ApishowDocEntry`, `ApishowMiddleware`, `ApishowListenOptions`, `ApishowServer`, `OpenApiDocument`, `NextFunction`. `ApishowListenOptions` takes `port` (`8788`) and `host` (`127.0.0.1`).

## OpenAPI support

OpenAPI 3.x only; Swagger 2 and documents without `openapi` raise `InvalidDocumentError`. See [OpenAPI support](../README.md#openapi-support).

## Publishing

```bash
npm login --registry=https://registry.npmjs.org
npm publish
```

`prepublishOnly` syncs `ui/` from `frontend/dist`, verifies the assets, then builds and runs the tests. `publishConfig` pins `access: public` and the official registry. Published versions cannot be overwritten.

`ui/` is copied from `frontend/dist` by `npm run sync-ui`, which clears the destination first and rebuilds the frontend unless `APISHOW_SKIP_BUILD=1`.

## License

[Apache-2.0](./LICENSE) · third-party components in [NOTICE](./NOTICE) and [THIRD-PARTY-NOTICES](./THIRD-PARTY-NOTICES)
