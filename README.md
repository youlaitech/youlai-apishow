# ApiShow

[![Maven Central](https://img.shields.io/maven-central/v/tech.youlai/apishow-spring-boot-starter)](https://central.sonatype.com/artifact/tech.youlai/apishow-spring-boot-starter)
[![npm](https://img.shields.io/npm/v/@apishow/apishow)](https://www.npmjs.com/package/@apishow/apishow)
[![license](https://img.shields.io/badge/license-Apache--2.0-blue)](./LICENSE)

**English** | [简体中文](./README.zh-CN.md)

Modern OpenAPI 3 documentation UI. One frontend, multiple runtimes — grouped navigation, schema rendering, live debugging, and export.

[Documentation](https://www.youlai.tech/docs/ecosystem/apishow/) · [Live Demo](https://api.youlai.tech/doc.html)

## Spring Boot

```xml
<dependency>
    <groupId>tech.youlai</groupId>
    <artifactId>apishow-spring-boot-starter</artifactId>
    <version>0.4.1</version>
</dependency>
```

Requires Java 17+, Spring Boot 4.x, springdoc-openapi 3.x. Open `http://localhost:8080/doc.html` — no further configuration. Gateway aggregation: use `apishow-gateway-spring-boot-starter`.

## Node.js

```bash
npm install @apishow/apishow
```

```js
import { apishow } from "@apishow/apishow";
app.use(apishow({ document: openApiDocument, upstream: "http://127.0.0.1:8080" }));
```

CLI and all options: [node/README.md](./node/README.md).

## Repository

```
frontend/   Shared UI (Vue 3 + Vite)
java/       Maven modules — tech.youlai:apishow-*
node/       npm package @apishow/apishow
```

Build the frontend first (`cd frontend && pnpm install && pnpm build`), then `mvn clean verify`. Each runtime is published independently.

## License

[Apache-2.0](./LICENSE)
