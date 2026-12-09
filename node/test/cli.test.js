const test = require("node:test");
const assert = require("node:assert/strict");
const { execFile } = require("node:child_process");
const path = require("node:path");

const cli = path.join(__dirname, "..", "dist", "cli.js");
const version = require("../package.json").version;

function run(args) {
  return new Promise((resolve) => {
    execFile(process.execPath, [cli, ...args], (error, stdout, stderr) => {
      resolve({ code: error ? error.code : 0, stdout, stderr });
    });
  });
}

test("--version prints the package version", async () => {
  const result = await run(["--version"]);
  assert.equal(result.code, 0);
  assert.equal(result.stdout.trim(), version);
});

test("--help prints usage", async () => {
  const result = await run(["--help"]);
  assert.equal(result.code, 0);
  assert.match(result.stdout, /Usage:/);
  assert.match(result.stdout, /--spec/);
});

test("missing document source exits with an error", async () => {
  const result = await run([]);
  assert.equal(result.code, 1);
  assert.match(result.stderr, /--spec or --docs/);
});
