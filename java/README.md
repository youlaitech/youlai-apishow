# ApiShow for Spring Boot

**English** | [简体中文](./README.zh-CN.md)

Documentation UI starters for Spring Boot MVC and Spring Cloud Gateway. Part of [ApiShow](../README.md).

## Screenshots

| Light | Dark |
| --- | --- |
| ![Light theme](https://raw.githubusercontent.com/youlaitech/youlai-apishow/master/docs/screenshots/apishow-light.png) | ![Dark theme](https://raw.githubusercontent.com/youlaitech/youlai-apishow/master/docs/screenshots/apishow-dark.png) |

## Requirements

Java 17+, Spring Boot 4.x (built against 4.0.5), springdoc-openapi 3.x (built against 3.1.1).

## Modules

| Artifact | Purpose |
| --- | --- |
| `apishow-spring-boot-starter` | Documentation UI for a single Spring Boot MVC application |
| `apishow-gateway-spring-boot-starter` | Documentation UI aggregating the services behind Spring Cloud Gateway |
| `apishow-core` | UI resources and configuration shared by both starters |
| `apishow-dependencies` | BOM managing the versions of the modules above |

## Installation

### Maven

```xml
<dependency>
    <groupId>tech.youlai</groupId>
    <artifactId>apishow-spring-boot-starter</artifactId>
    <version>0.4.1</version>
</dependency>
```

### Gradle

```kotlin
implementation("tech.youlai:apishow-spring-boot-starter:0.4.1")
```

### Using the BOM

```xml
<dependencyManagement>
    <dependencies>
        <dependency>
            <groupId>tech.youlai</groupId>
            <artifactId>apishow-dependencies</artifactId>
            <version>0.4.1</version>
            <type>pom</type>
            <scope>import</scope>
        </dependency>
    </dependencies>
</dependencyManagement>
```

With the BOM imported, ApiShow dependencies need no `<version>`.

## Single application

The starter marks springdoc as `optional` and does not bring it transitively. Add `springdoc-openapi-starter-webmvc-ui` unless the application already uses springdoc — it serves `/v3/api-docs`.

```yaml
# application.yml — the values shown are the defaults
apishow:
  enabled: true
  path: /doc.html
```

Open `http://localhost:8080/doc.html`. Page assets stay at `/apishow/**` regardless of `apishow.path`, and a servlet context path is applied to them.

## Gateway aggregation

Add `apishow-gateway-spring-boot-starter` to the gateway application. Its springdoc dependency is `optional`, so the gateway does not serve documents through springdoc.

```yaml
apishow:
  gateway:
    services:
      - system-service
      - order-service
    api-docs-path: /v3/api-docs
```

- Auto-configuration activates for reactive applications with Spring Cloud Gateway (`RouteLocator`) on the classpath.
- Each service name must resolve through Spring Cloud LoadBalancer; documents are fetched in parallel over `lb://<service>` + `api-docs-path`.
- `spring.webflux.base-path` is applied to the page assets.

## Configuration reference

### `apishow` — both starters

| Property | Type | Default | Description |
| --- | --- | --- | --- |
| `apishow.enabled` | `boolean` | `true` | `false` disables the UI: no entry controller, no static resources |
| `apishow.path` | `String` | `/doc.html` | Document entry path; assets stay at `/apishow/**` |

### `apishow.gateway` — gateway starter only

| Property | Type | Default | Description |
| --- | --- | --- | --- |
| `apishow.gateway.services` | `List<String>` | `[]` | Services to aggregate; each name matches a Gateway route `serviceId` |
| `apishow.gateway.api-docs-path` | `String` | `/v3/api-docs` | OpenAPI endpoint path on each service |

## Endpoints

### Single application

| Path | Description |
| --- | --- |
| `/doc.html` | Document entry (`apishow.path`) |
| `/apishow/**` | Bundled UI assets |
| `/v3/api-docs` | OpenAPI document, served by springdoc |

### Gateway

| Path | Description |
| --- | --- |
| `/doc.html` | Document entry |
| `/apishow/**` | Bundled UI assets |
| `/v3/api-docs/swagger-config` | Service list for the UI switcher (springdoc-compatible shape) |
| `/v3/api-docs/{serviceName}` | Raw document of one service |
| `/v3/api-docs/aggregate` | All services merged into one document |

`aggregate` merges paths under a `/<serviceName>` prefix, de-duplicates tags by name, merges `components.schemas` with later documents overriding same-named schemas, and takes `openapi` and `info` from the first document.

Entry controllers are annotated `@Hidden`, so they never appear as a group in the OpenAPI document.

## OpenAPI support

See [OpenAPI support](../README.md#openapi-support).

## Building and publishing

Requires JDK 17+, Maven 3.9+ and `frontend/dist`; the build fails when the frontend output is missing.

```bash
cd java
mvn clean verify -Dgpg.skip=true
```

Maven Central:

1. Bump the version. `mvn versions:set -DnewVersion=<x.y.z> -DgenerateBackupPoms=false` updates the modules inheriting the parent POM only; `apishow-dependencies` does not inherit it, so edit its `<version>` by hand.
2. `mvn clean verify` — tests, compile, sources, javadoc and GPG signatures.
3. `mvn clean deploy` — uploads to the Central Portal.
4. Confirm **Publish** in the [Central Portal](https://central.sonatype.com/publishing/deployments); nothing is resolvable before that.

Published versions cannot be overwritten.

## License

[Apache-2.0](../LICENSE) · third-party components in [NOTICE](../NOTICE) and [THIRD-PARTY-NOTICES](../THIRD-PARTY-NOTICES)
