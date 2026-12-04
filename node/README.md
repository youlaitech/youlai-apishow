# @apishow/apishow

[![npm](https://img.shields.io/npm/v/@apishow/apishow)](https://www.npmjs.com/package/@apishow/apishow)
[![license](https://img.shields.io/npm/l/@apishow/apishow)](./LICENSE)

**English** | [简体中文](./README.zh-CN.md)

Modern OpenAPI 3 documentation UI for Node.js. Zero-dependency Connect middleware and CLI — browsing, live debugging, and export from your own server.

## Install

```bash
npm install @apishow/apishow   # Node.js 18+
```

## Usage

```bash
# CLI
npx @apishow/apishow --spec ./openapi.json --upstream http://127.0.0.1:8080
# → http://127.0.0.1:8788/apishow/
```

```js
// Express (also works with NestJS, Fastify, Koa, plain http)
import { apishow } from "@apishow/apishow";
app.use(apishow({
  document: openApiDocument,          // or docUrl / docs for remote & multi-group
  upstream: "http://127.0.0.1:8080",  // debug request target
}));
// → UI at /apishow/, document at /v3/api-docs
```

## Options

| Option | Default | Description |
| --- | --- | --- |
| `document` | — | Inline OpenAPI object or async factory |
| `docUrl` | — | Remote document URL, fetched server-side |
| `docs` | — | `[{ name, url }]` for multi-group mode |
| `upstream` | — | Backend target for debug requests |
| `route` | `/apishow` | UI mount path |
| `docsPath` | `/v3/api-docs` | Document endpoint path |

Supports OpenAPI 3.0 / 3.1 / 3.2; all document sources are proxied same-origin.

## Publish

`publishConfig` fixes `access: public` and the official registry, so a local `.npmrc` mirror does not affect publishing:

```bash
npm login --registry=https://registry.npmjs.org
npm pack --dry-run
npm publish
```

Published versions are immutable; bump `package.json` before each release.

## License

[Apache-2.0](./LICENSE) · Part of [ApiShow](https://github.com/youlaitech/youlai-apishow)
