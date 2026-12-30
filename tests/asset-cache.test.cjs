const test = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");

test("all generated data and local code references use content hashes", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  const assets = [...html.matchAll(/(?:href|src)="(?:\.\/)?([a-z-]+\.(?:css|js))\?v=([^"]+)"/g)];
  assert.ok(assets.length >= 13);
  for (const [, file, version] of assets) {
    const hash = require("node:crypto").createHash("sha256")
      .update(fs.readFileSync(path.join(__dirname, "..", file))).digest("hex").slice(0, 16);
    assert.equal(version, hash, file);
  }
});

test("publishes every local script referenced by the page", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  const workflow = fs.readFileSync(path.join(__dirname, "..", ".github/workflows/pages.yml"), "utf8");
  const localScripts = [...html.matchAll(/<script defer[^>]*?\ssrc="([^":]+?\.js)\?v=/g)]
    .map((match) => match[1].replace(/^\.\//, ""))
    .filter((asset) => !asset.startsWith("http"));

  for (const script of localScripts) {
    assert.match(
      workflow,
      new RegExp(`\\b${script.replace(".", "\\.")}\\b`),
      `${script} should be copied into the Pages artifact`,
    );
  }
});
