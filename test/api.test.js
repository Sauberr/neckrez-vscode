// Tests the API client (the part of the extension that does not need VS Code).
const test = require("node:test");
const assert = require("node:assert/strict");
const { Api, ApiError } = require("../out/api.js");

function withFetch(handler, fn) {
  const orig = globalThis.fetch;
  globalThis.fetch = handler;
  return fn().finally(() => { globalThis.fetch = orig; });
}
const json = (s, b, h = {}) => new Response(JSON.stringify(b), { status: s, headers: h });

test("lists servers with the key and user agent", () => withFetch(async (url, init) => {
  assert.equal(url, "https://x.test/api/v1/servers");
  assert.equal(init.headers.Authorization, "Bearer nek_a");
  assert.match(init.headers["User-Agent"], /^neckrez-vscode\/1\.2\.3$/);
  return json(200, { servers: [{ id: "1", name: "a", status: "running", ip: "1.2.3.4" }] });
}, async () => {
  const s = await new Api("https://x.test/", "nek_a", "1.2.3").servers();
  assert.equal(s[0].ip, "1.2.3.4");
}));

test("catalogue goes without a key", () => withFetch(async (url, init) => {
  assert.equal(init.headers.Authorization, undefined);
  return json(200, { plans: [], locations: [], os_images: [] });
}, async () => {
  await new Api("https://x.test", undefined, "1").catalog();
}));

test("no key fails before any request", async () => {
  await assert.rejects(new Api("https://x.test", undefined, "1").servers(), (e) => e instanceof ApiError && e.status === 401);
});

test("403 names the missing permission", () => withFetch(async () => json(403, { detail: "Forbidden" }, { "X-Required-Scope": "destroy" }), async () => {
  await assert.rejects(new Api("https://x.test", "nek_a", "1").remove("s1"), /destroy/);
}));

test("rename sends PATCH with the name; balance is a number", () => withFetch(async (url, init) => {
  if (init.method === "PATCH") {
    assert.deepEqual(JSON.parse(init.body), { name: "web-2" });
    return json(200, { id: "s1", name: "web-2" });
  }
  return json(200, { balance: 12.5, transactions: [] });
}, async () => {
  const api = new Api("https://x.test", "nek_a", "1");
  assert.equal((await api.rename("s1", "web-2")).name, "web-2");
  assert.equal(await api.balance(), 12.5);
}));
