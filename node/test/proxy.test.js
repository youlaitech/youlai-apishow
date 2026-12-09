const test = require("node:test");
const assert = require("node:assert/strict");
const zlib = require("node:zlib");
const { apishow, createApishowHandler } = require("../dist/index.js");
const { withServer, startStub, closeStub } = require("./helpers.js");

test("upstream receives method, path and body", async () => {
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

test("unknown paths fall through to next without upstream", async () => {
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

test("compressed upstream response is decompressed before reaching the client", async () => {
  const payload = JSON.stringify({ hello: "compressed" });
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
      assert.equal((await response.json()).hello, "compressed");
    });
  } finally {
    await closeStub(stub);
  }
});

test("oversized upstream request body returns 413", async () => {
  const stub = await startStub((req, res) => {
    req.resume();
    req.on("end", () => {
      res.writeHead(200);
      res.end();
    });
  });
  try {
    const handler = createApishowHandler({ upstream: stub.origin });
    await withServer(handler, async (base) => {
      const response = await fetch(base + "/api/v1/upload", {
        method: "POST",
        headers: { "content-type": "application/octet-stream" },
        body: Buffer.alloc(11 * 1024 * 1024),
      });
      assert.equal(response.status, 413);
    });
  } finally {
    await closeStub(stub);
  }
});
