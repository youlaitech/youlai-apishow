const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { apishow, createApishowHandler, createApishowServer } = require("../dist/index.js");
const { UI_READY, withServer } = require("./helpers.js");

test("UI page references the built assets", { skip: !UI_READY }, async () => {
  const handler = createApishowHandler({ document: { openapi: "3.1.0", paths: {} } });
  await withServer(handler, async (base) => {
    const page = await fetch(base + "/apishow/");
    assert.equal(page.status, 200);
    assert.match(page.headers.get("cache-control") ?? "", /no-cache/);
    const html = await page.text();
    const asset = html.match(/\/apishow\/assets\/[^"']+\.js/);
    assert.ok(asset, "index.html should reference scripts under /apishow/assets/");
    const script = await fetch(base + asset[0]);
    assert.equal(script.status, 200);
    assert.match(script.headers.get("content-type") ?? "", /javascript/);
    assert.match(script.headers.get("cache-control") ?? "", /immutable/);
  });
});

test("POST to a UI path returns 405 with Allow header", async () => {
  await withServer(createApishowHandler({}), async (base) => {
    const response = await fetch(base + "/apishow/", { method: "POST" });
    assert.equal(response.status, 405);
    assert.equal(response.headers.get("allow"), "GET, HEAD");
  });
});

test("HEAD on a UI path returns headers without a body", { skip: !UI_READY }, async () => {
  await withServer(createApishowHandler({}), async (base) => {
    const response = await fetch(base + "/apishow/", { method: "HEAD" });
    assert.equal(response.status, 200);
    assert.equal(await response.text(), "");
  });
});

test("/doc.html redirects to the UI", { skip: !UI_READY }, async () => {
  await withServer(createApishowHandler({}), async (base) => {
    const response = await fetch(base + "/doc.html", { redirect: "manual" });
    assert.equal(response.status, 302);
    assert.equal(response.headers.get("location"), "/apishow/");
  });
});

test("entry option makes /doc.html the UI entry point", { skip: !UI_READY }, async () => {
  const handler = createApishowHandler({ entry: "/doc.html", document: { openapi: "3.1.0", paths: {} } });
  await withServer(handler, async (base) => {
    const page = await fetch(base + "/doc.html");
    assert.equal(page.status, 200);
    const html = await page.text();
    const asset = html.match(/\/apishow\/assets\/[^"']+\.js/);
    assert.ok(asset, "index.html still references scripts under /apishow/assets/");
    assert.equal((await fetch(base + asset[0])).status, 200);

    const original = await fetch(base + "/apishow/", { redirect: "manual" });
    assert.equal(original.status, 302);
    assert.equal(original.headers.get("location"), "/doc.html");

    const trailing = await fetch(base + "/doc.html/", { redirect: "manual" });
    assert.equal(trailing.status, 302);
    assert.equal(trailing.headers.get("location"), "/doc.html");
  });
});

test("path traversal cannot read files outside the package", { skip: !UI_READY }, async () => {
  await withServer(createApishowHandler({}), async (base) => {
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

test("root mount serves the page without a redirect loop", { skip: !UI_READY }, async () => {
  const handler = createApishowHandler({ route: "/", document: { openapi: "3.1.0", paths: {} } });
  await withServer(handler, async (base) => {
    const page = await fetch(base + "/", { redirect: "manual" });
    assert.equal(page.status, 200);
    assert.match(await page.text(), /\/apishow\/assets\//);
    const doc = await fetch(base + "/v3/api-docs");
    assert.equal(doc.status, 200);
  });
});

test("standalone server redirects the root path to the UI", { skip: !UI_READY }, async () => {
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

test("middleware passes errors to next instead of responding itself", async () => {
  const middleware = apishow({
    document: () => {
      throw new Error("factory failed");
    },
  });
  let received;
  await withServer((req, res) => {
    middleware(req, res, (error) => {
      received = error;
      res.writeHead(503);
      res.end("host handler");
    });
  }, async (base) => {
    const response = await fetch(base + "/v3/api-docs");
    assert.equal(response.status, 503);
    assert.equal(received?.message, "factory failed");
  });
});

test("raw handler returns 500 when no next is available", async () => {
  const handler = createApishowHandler({
    document: () => {
      throw new Error("factory failed");
    },
  });
  await withServer(handler, async (base) => {
    const response = await fetch(base + "/v3/api-docs");
    assert.equal(response.status, 500);
    assert.equal((await response.json()).error, "factory failed");
  });
});
