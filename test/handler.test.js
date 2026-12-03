const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { apishow, createApishowHandler } = require("../dist/index.js");

async function withServer(handler, callback) {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const base = "http://127.0.0.1:" + address.port;
  try {
    await callback(base);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test("页面注入运行时配置并托管静态资源", async () => {
  const handler = createApishowHandler({ docUrl: "/api-docs-json", title: "测试文档" });
  await withServer(handler, async (base) => {
    const page = await fetch(base + "/apishow/");
    assert.equal(page.status, 200);
    const html = await page.text();
    assert.match(html, /__APISHOW_CONFIG__/);
    assert.match(html, /api-docs-json/);
    assert.match(html, /测试文档/);

    const script = await fetch(base + "/apishow/app.js");
    assert.equal(script.status, 200);
    const scriptType = script.headers.get("content-type");
    assert.ok(scriptType);
    assert.match(scriptType, /javascript/);

    const style = await fetch(base + "/apishow/style.css");
    assert.equal(style.status, 200);
    const styleType = style.headers.get("content-type");
    assert.ok(styleType);
    assert.match(styleType, /text\/css/);
  });
});

test("document 选项提供同源 openapi.json", async () => {
  const document = { openapi: "3.1.0", info: { title: "demo" }, paths: {} };
  const handler = createApishowHandler({ document });
  await withServer(handler, async (base) => {
    const response = await fetch(base + "/apishow/openapi.json");
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), document);
  });
});

test("未配置 document 时 openapi.json 返回 404", async () => {
  const handler = createApishowHandler({ docUrl: "/v3/api-docs" });
  await withServer(handler, async (base) => {
    const response = await fetch(base + "/apishow/openapi.json");
    assert.equal(response.status, 404);
  });
});

test("非 3.x 文档返回 400", async () => {
  const handler = createApishowHandler({ document: { swagger: "2.0", paths: {} } });
  await withServer(handler, async (base) => {
    const response = await fetch(base + "/apishow/openapi.json");
    assert.equal(response.status, 400);
    const body = await response.json();
    assert.match(body.error, /OpenAPI 3/);
  });
});

test("非法编码路径不会返回 500", async () => {
  const handler = createApishowHandler({ docUrl: "/v3/api-docs" });
  await withServer(handler, async (base) => {
    const response = await new Promise((resolve, reject) => {
      http
        .get(base + "/apishow/%E0%A4%A", (res) => {
          res.resume();
          res.on("end", () => resolve(res));
        })
        .on("error", reject);
    });
    assert.notEqual(response.statusCode, 500);
  });
});

test("非文档路径交给 next", async () => {
  const middleware = apishow({ route: "/docs" });
  await withServer((req, res) => middleware(req, res, () => {
    res.writeHead(200, { "Content-Type": "text/plain" });
    res.end("fallback");
  }), async (base) => {
    const response = await fetch(base + "/other");
    assert.equal(await response.text(), "fallback");
    const page = await fetch(base + "/docs/");
    assert.equal(page.status, 200);
  });
});

test("Express 挂载后通过 originalUrl 识别文档路径", async () => {
  const middleware = apishow({ route: "/apishow" });
  await withServer((req, res) => {
    req.originalUrl = req.url;
    req.url = "/";
    middleware(req, res, () => {
      res.writeHead(404).end();
    });
  }, async (base) => {
    const response = await fetch(base + "/apishow/");
    assert.equal(response.status, 200);
    assert.match(await response.text(), /__APISHOW_CONFIG__/);
  });
});

test("HEAD 请求返回响应头但不返回正文", async () => {
  const handler = createApishowHandler({ docUrl: "/api-docs-json" });
  await withServer(handler, async (base) => {
    const response = await fetch(base + "/apishow/", { method: "HEAD" });
    assert.equal(response.status, 200);
    assert.equal(await response.text(), "");
  });
});

test("非 GET/HEAD 方法返回 405", async () => {
  const handler = createApishowHandler({ docUrl: "/api-docs-json" });
  await withServer(handler, async (base) => {
    const response = await fetch(base + "/apishow/", { method: "POST" });
    assert.equal(response.status, 405);
  });
});

test("自定义 route 生效并推导文档地址", async () => {
  const handler = createApishowHandler({
    route: "/docs/",
    document: { openapi: "3.1.0", paths: {} },
  });
  await withServer(handler, async (base) => {
    const matched = await fetch(base + "/docs/");
    assert.equal(matched.status, 200);
    assert.match(await matched.text(), /"docUrl":"\/docs\/openapi\.json"/);
    const unmatched = await fetch(base + "/apishow/");
    assert.equal(unmatched.status, 404);
  });
});

test("根路径挂载时文档地址不出现双斜杠", async () => {
  const handler = createApishowHandler({
    route: "///",
    document: { openapi: "3.1.0", paths: {} },
  });
  await withServer(handler, async (base) => {
    const page = await fetch(base + "/");
    assert.equal(page.status, 200);
    assert.match(await page.text(), /"docUrl":"\/openapi\.json"/);
    const doc = await fetch(base + "/openapi.json");
    assert.equal(doc.status, 200);
  });
});

test("document 支持异步函数", async () => {
  const document = { openapi: "3.0.3", paths: {} };
  const handler = createApishowHandler({ document: async () => document });
  await withServer(handler, async (base) => {
    const response = await fetch(base + "/apishow/openapi.json");
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), document);
  });
});

test("同时传入 document 与 docUrl 时 document 优先", async () => {
  const document = { openapi: "3.1.0", info: { title: "内置文档" }, paths: {} };
  const handler = createApishowHandler({
    docUrl: "/external-docs",
    document,
  });
  await withServer(handler, async (base) => {
    const page = await fetch(base + "/apishow/");
    const html = await page.text();
    assert.match(html, /"docUrl":"\/apishow\/openapi\.json"/);
    assert.doesNotMatch(html, /external-docs/);

    const response = await fetch(base + "/apishow/openapi.json");
    assert.deepEqual(await response.json(), document);
  });
});
