# ApiShow

[![Maven Central](https://img.shields.io/maven-central/v/tech.youlai/apishow-spring-boot-starter)](https://central.sonatype.com/artifact/tech.youlai/apishow-spring-boot-starter)
[![npm](https://img.shields.io/npm/v/@apishow/apishow)](https://www.npmjs.com/package/@apishow/apishow)
[![license](https://img.shields.io/badge/license-Apache--2.0-blue)](./LICENSE)

**English** | [简体中文](./README.zh-CN.md)

OpenAPI 3 documentation UI for Spring Boot and Node.js. It renders the OpenAPI document an application already produces; it does not generate documents or define the protocol.

[Documentation](https://www.youlai.tech/docs/ecosystem/apishow/) · [Live demo](https://api.youlai.tech/doc.html) · [Issues](https://github.com/youlaitech/youlai-apishow/issues) · [Security](./SECURITY.md)

## Runtimes

| Runtime | Artifact | Registry | Docs |
| --- | --- | --- | --- |
| Spring Boot (WebMvc) | `tech.youlai:apishow-spring-boot-starter` | Maven Central | [java/README.md](./java/README.md) |
| Spring Cloud Gateway (WebFlux) | `tech.youlai:apishow-gateway-spring-boot-starter` | Maven Central | [java/README.md](./java/README.md#gateway-aggregation) |
| Node.js (Express, NestJS, Fastify, plain `http`) | `@apishow/apishow` | npm | [node/README.md](./node/README.md) |

## Quick start

Spring Boot — add the starter, then open `http://localhost:8080/doc.html`:

```xml
<dependency>
    <groupId>tech.youlai</groupId>
    <artifactId>apishow-spring-boot-starter</artifactId>
    <version>0.4.1</version>
</dependency>
```

Node.js — mount the middleware, or serve a document file with the CLI:

```bash
npm install @apishow/apishow
npx @apishow/apishow --spec ./openapi.json
```

## Screenshots

| Saved authorization | Header auto-fill |
| --- | --- |
| ![Saved authorization](docs/screenshots/apishow-auth-saved.png) | ![Authorization header filled automatically](docs/screenshots/apishow-auth-header.png) |

| Response field comments | Export |
| --- | --- |
| ![Response field comments in debug output](docs/screenshots/apishow-response-comments.png) | ![Export to Word or Markdown](docs/screenshots/apishow-export.png) |

## Features

- Grouped navigation — tags with `x-group` sub-groups, keyword search (`/` focuses the search box)
- Schema view — parameter tables, request bodies and responses; local `$ref`, `allOf`, `oneOf` / `anyOf`, circular references
- Live debugging — requests are sent from the page origin; auth values, global headers, base URL and request history stay in the browser
- Authorization — obtain a token from a login endpoint or paste one; save it in the browser and fill the `Authorization` header automatically
- Request code — cURL, PowerShell, JavaScript, TypeScript, Java, Python, Go, PHP, HTTP
- Export — select tags or endpoints and export to Word or Markdown; raw OpenAPI JSON view, copy and download
- Theme — light and dark, persisted together with the collapsed group state
- Language — Chinese and English UI, including Element Plus components; the choice is saved in the browser

## OpenAPI support

| Version | Behavior |
| --- | --- |
| `3.0.x` / `3.1.x` | Parsed; `$ref` inlined, circular references kept as `$ref` |
| `3.2.x` | Rendered with 3.1 semantics; 3.2-only fields are not interpreted |
| `2.0` (Swagger) | Rejected |

Two `x-` extensions are read for ecosystem compatibility: `x-order` (display order, smaller first) and `x-group` (sub-group for three-level navigation). Swagger UI parameters such as `tagsSorter` and `operationsSorter` are not read.

## Repository layout

```
frontend/   Vue 3 + Vite sources; every runtime packages frontend/dist
java/       Maven modules — tech.youlai:apishow-*
node/       npm package — @apishow/apishow
```

## Build from source

Requires Node.js 22+, pnpm, JDK 17+ and Maven 3.9+.

```bash
cd frontend && pnpm install && pnpm test && pnpm build
cd ../java && mvn clean verify
cd ../node && npm install && npm run build && npm test
```

The Java build fails when `frontend/dist` is missing. Publishing is documented per runtime: [Maven Central](./java/README.md#building-and-publishing), [npm](./node/README.md#publishing).

## License

[Apache-2.0](./LICENSE) · third-party components in [NOTICE](./NOTICE) and [THIRD-PARTY-NOTICES](./THIRD-PARTY-NOTICES)
