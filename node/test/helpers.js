const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");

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

module.exports = { UI_READY, withServer, startStub, closeStub, jsonStub };
