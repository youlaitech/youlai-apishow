const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { apishow, createApishowHandler, createApishowServer } = require("../dist/index.js");

const UI_READY = fs.existsSync(path.join(__dirname, "..", "ui", "index.html"));

async function withServer(handler, callback) {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = "http://127.0.0.1:" + server.address().port;
  try {
    await callback(base);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

async function startStub(handler) {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { server, origin: "http://127.0.0.1:" + server.address().port };
}

async function closeStub(stub) {
  await new Promise((resolve) => stub.server.close(resolve));
}

function jsonStub(document) {
  return (req, res) => {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(document));
  };
}

test("界面首页引用 Vue 构建产物且静态资源可访问", { skip: !UI_READY }, async () => {
  const handler = createApishowHandler({ document: { openapi: "3.1.0", paths: {} } });
  await withServer(handler, async (base) => {
    const page = await fetch(base + "/apishow/");
    assert.equal(page.status, 200);
    assert.match(page.headers.get("cache-control") ?? "", /no-cache/);
    const html = await page.text();
    const asset = html.match(/\/apishow\/assets\/[^"']+\.js/);
    assert.ok(asset, "index.html 应引用 /apishow/assets/ 下的脚本");
    const script = await fetch(base + asset[0]);
    assert.equal(script.status, 200);
    assert.match(script.headers.get("content-type") ?? "", /javascript/);
    assert.match(script.headers.get("cache-control") ?? "", /immutable/);
  });
});

test("document 选项在 /v3/api-docs 同源提供文档", async () => {
  const document = { openapi: "3.1.0", info: { title: "demo" }, paths: {} };
  const handler = createApishowHandler({ document });
  await withServer(handler, async (base) => {
    const response = await fetch(base + "/v3/api-docs");
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), document);
  });
});

test("Swagger 2 文档返回 400", async () => {
  const handler = createApishowHandler({ document: { swagger: "2.0", paths: {} } });
  await withServer(handler, async (base) => {
    const response = await fetch(base + "/v3/api-docs");
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /OpenAPI 3/);
  });
});

test("document 支持异步工厂且优先于 docUrl", async () => {
  const document = { openapi: "3.0.3", paths: {} };
  const handler = createApishowHandler({ document: async () => document, docUrl: "/unused" });
  await withServer(handler, async (base) => {
    const response = await fetch(base + "/v3/api-docs");
    assert.deepEqual(await response.json(), document);
  });
});

test("docUrl 由服务端拉取并同源提供", async () => {
  const stub = await startStub(jsonStub({ openapi: "3.0.3", info: { title: "远程文档" }, paths: {} }));
  try {
    const handler = createApishowHandler({ docUrl: stub.origin + "/v3/api-docs" });
    await withServer(handler, async (base) => {
      const response = await fetch(base + "/v3/api-docs");
      assert.equal(response.status, 200);
      assert.equal((await response.json()).info.title, "远程文档");
    });
  } finally {
    await closeStub(stub);
  }
});

test("docs 多分组提供 swagger-config 并服务端代理各组文档", async () => {
  const stub = await startStub((req, res) => {
    const name = decodeURIComponent((req.url ?? "").split("?")[0].split("/").pop() || "");
    jsonStub({ openapi: "3.1.0", info: { title: name }, paths: {} })(req, res);
  });
  try {
    const handler = createApishowHandler({
      docs: [{ name: "用户服务", url: stub.origin + "/groups/" + encodeURIComponent("用户服务") }],
    });
    await withServer(handler, async (base) => {
      const config = await fetch(base + "/v3/api-docs/swagger-config");
      assert.equal(config.status, 200);
      const body = await config.json();
      assert.equal(body.urls.length, 1);
      assert.equal(body.urls[0].name, "用户服务");
      assert.equal(body.urls[0].url, "/v3/api-docs/" + encodeURIComponent("用户服务"));
      const group = await fetch(base + body.urls[0].url);
      assert.equal((await group.json()).info.title, "用户服务");
    });
  } finally {
    await closeStub(stub);
  }
});

test("未配置 docs 时 swagger-config 返回 404（前端降级单体模式）", async () => {
  const handler = createApishowHandler({ document: { openapi: "3.1.0", paths: {} } });
  await withServer(handler, async (base) => {
    const response = await fetch(base + "/v3/api-docs/swagger-config");
    assert.equal(response.status, 404);
  });
});

test("分组名含 % 时单次解码即可命中（不重复解码）", async () => {
  const stub = await startStub(jsonStub({ openapi: "3.1.0", info: { title: "带百分号的分组" }, paths: {} }));
  try {
    const handler = createApishowHandler({
      docs: [{ name: "进度100%服务", url: stub.origin + "/doc" }],
    });
    await withServer(handler, async (base) => {
      const group = await fetch(base + "/v3/api-docs/" + encodeURIComponent("进度100%服务"));
      assert.equal(group.status, 200);
      assert.equal((await group.json()).info.title, "带百分号的分组");
    });
  } finally {
    await closeStub(stub);
  }
});

test("upstream 代理调试请求并回传方法、路径与请求体", async () => {
  const stub = await startStub((req, res) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          method: req.method,
          path: req.url,
          body: JSON.parse(Buffer.concat(chunks).toString() || "{}"),
        })
      );
    });
  });
  try {
    const handler = createApishowHandler({ upstream: stub.origin });
    await withServer(handler, async (base) => {
      const response = await fetch(base + "/api/v1/users", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ username: "youlai" }),
      });
      assert.equal(response.status, 200);
      const echoed = await response.json();
      assert.equal(echoed.method, "POST");
      assert.equal(echoed.path, "/api/v1/users");
      assert.equal(echoed.body.username, "youlai");
    });
  } finally {
    await closeStub(stub);
  }
});

test("未配置 upstream 时未知路径交给 next", async () => {
  const middleware = apishow({});
  await withServer((req, res) => {
    middleware(req, res, () => {
      res.writeHead(200, { "Content-Type": "text/plain" });
      res.end("fallback");
    });
  }, async (base) => {
    const response = await fetch(base + "/other");
    assert.equal(await response.text(), "fallback");
  });
});

test("upstream 压缩响应剥离 content-encoding 后客户端可正常解压读取", async () => {
  const zlib = require("node:zlib");
  const payload = JSON.stringify({ hello: "压缩响应" });
  const stub = await startStub((req, res) => {
    const gz = zlib.gzipSync(Buffer.from(payload));
    res.writeHead(200, {
      "Content-Type": "application/json",
      "Content-Encoding": "gzip",
      "Content-Length": String(gz.length),
    });
    res.end(gz);
  });
  try {
    const handler = createApishowHandler({ upstream: stub.origin });
    await withServer(handler, async (base) => {
      const response = await fetch(base + "/api/v1/anything");
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("content-encoding"), null);
      assert.equal((await response.json()).hello, "压缩响应");
    });
  } finally {
    await closeStub(stub);
  }
});

test("POST 界面路径返回 405", async () => {
  const handler = createApishowHandler({});
  await withServer(handler, async (base) => {
    const response = await fetch(base + "/apishow/", { method: "POST" });
    assert.equal(response.status, 405);
  });
});

test("HEAD 界面路径返回响应头但无正文", { skip: !UI_READY }, async () => {
  const handler = createApishowHandler({});
  await withServer(handler, async (base) => {
    const response = await fetch(base + "/apishow/", { method: "HEAD" });
    assert.equal(response.status, 200);
    assert.equal(await response.text(), "");
  });
});

test("/doc.html 重定向到界面", { skip: !UI_READY }, async () => {
  const handler = createApishowHandler({});
  await withServer(handler, async (base) => {
    const response = await fetch(base + "/doc.html", { redirect: "manual" });
    assert.equal(response.status, 302);
    assert.equal(response.headers.get("location"), "/apishow/");
  });
});

test("路径穿越不会泄露包外文件", { skip: !UI_READY }, async () => {
  const handler = createApishowHandler({});
  await withServer(handler, async (base) => {
    const response = await new Promise((resolve, reject) => {
      http
        .get(base + "/apishow/%2e%2e/package.json", (res) => {
          res.resume();
          res.on("end", () => resolve(res));
        })
        .on("error", reject);
    });
    assert.notEqual(response.statusCode, 200);
  });
});

test("非法编码路径不返回 500", async () => {
  const handler = createApishowHandler({ document: { openapi: "3.1.0", paths: {} } });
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

test("根路径挂载：首页直出且不产生重定向循环", { skip: !UI_READY }, async () => {
  const handler = createApishowHandler({ route: "/", document: { openapi: "3.1.0", paths: {} } });
  await withServer(handler, async (base) => {
    const page = await fetch(base + "/", { redirect: "manual" });
    assert.equal(page.status, 200);
    assert.match(await page.text(), /\/apishow\/assets\//);
    const doc = await fetch(base + "/v3/api-docs");
    assert.equal(doc.status, 200);
  });
});

test("独立服务根路径与 /doc.html 重定向到界面", { skip: !UI_READY }, async () => {
  const server = createApishowServer({ document: { openapi: "3.1.0", paths: {} } });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = "http://127.0.0.1:" + server.address().port;
  try {
    const redirect = await fetch(base + "/", { redirect: "manual" });
    assert.equal(redirect.status, 302);
    assert.equal(redirect.headers.get("location"), "/apishow/");
    const page = await fetch(base + "/apishow/");
    assert.equal(page.status, 200);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
