// Loads the extension against a stub of the vscode module: activation must not throw and every
// command declared in package.json must be registered (and vice versa).
const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");
const pkg = require("../package.json");

const registered = new Map();
const contexts = {};
class Emitter { constructor() { this.l = []; this.event = (f) => { this.l.push(f); return { dispose() {} }; }; } fire(v) { this.l.forEach((f) => f(v)); } dispose() {} }
const disposable = { dispose() {} };
const vscode = {
  EventEmitter: Emitter,
  TreeItem: class { constructor(label, state) { this.label = label; this.collapsibleState = state; } },
  TreeItemCollapsibleState: { None: 0 },
  ThemeIcon: class { constructor(id, color) { this.id = id; this.color = color; } },
  ThemeColor: class { constructor(id) { this.id = id; } },
  MarkdownString: class { constructor() { this.value = ""; } appendMarkdown(s) { this.value += s; return this; } },
  StatusBarAlignment: { Left: 1 },
  ProgressLocation: { Notification: 15 },
  Uri: { parse: (s) => ({ toString: () => s }) },
  window: {
    createTreeView: (id, o) => ({ visible: false, selection: [], onDidChangeVisibility: () => disposable, dispose() {}, provider: o.treeDataProvider }),
    createStatusBarItem: () => ({ show() {}, hide() {}, dispose() {} }),
    showInformationMessage: async () => undefined, showWarningMessage: async () => undefined, showErrorMessage: async () => undefined,
    withProgress: async (o, fn) => fn(), setStatusBarMessage() {},
  },
  commands: {
    registerCommand: (id, fn) => { registered.set(id, fn); return disposable; },
    executeCommand: async (id, k, v) => { if (id === "setContext") contexts[k] = v; },
  },
  workspace: {
    getConfiguration: () => ({ get: (k, d) => d }),
    onDidChangeConfiguration: () => disposable,
  },
  env: { openExternal: async () => true, clipboard: { writeText: async () => {} } },
};
const origLoad = Module._load;
Module._load = function (request, ...rest) { return request === "vscode" ? vscode : origLoad.call(this, request, ...rest); };

test("activates and registers exactly the declared commands", async () => {
  const ext = require("../out/extension.js");
  const secrets = new Map();
  const context = {
    subscriptions: [],
    extension: { packageJSON: pkg },
    secrets: { get: async (k) => secrets.get(k), store: async (k, v) => secrets.set(k, v), delete: async (k) => secrets.delete(k), onDidChange: () => disposable },
  };
  ext.activate(context);
  const declared = pkg.contributes.commands.map((c) => c.command).sort();
  assert.deepEqual([...registered.keys()].sort(), declared);
  // Every command used in menus exists
  for (const items of Object.values(pkg.contributes.menus)) for (const m of items) assert.ok(declared.includes(m.command), m.command);
  // With no key the tree is empty (the welcome view shows) and the context key is false
  const provider = new (require("../out/tree.js").ServersProvider)(async () => ({ hasKey: false }));
  assert.deepEqual(await provider.getChildren(), []);
  assert.equal(contexts["neckrez.hasKey"], false);
  for (const d of context.subscriptions) d.dispose && d.dispose();
});

test("tree shows servers with status and IP", async () => {
  const { ServersProvider } = require("../out/tree.js");
  const p = new ServersProvider(async () => ({ hasKey: true, servers: async () => [
    { id: "a", name: "web-1", status: "running", ip: "1.2.3.4", location: { code: "AMS" }, plan: { id: "ion", price_hour: 0.02 }, provider: "vultr" },
    { id: "b", name: "job", status: "installing", ip: "", provider: "vultr" },
  ] }));
  const items = await p.getChildren();
  assert.equal(items[0].description, "1.2.3.4 · AMS");
  assert.equal(items[0].contextValue, "server.running.ip");
  assert.equal(items[1].contextValue, "server.installing");
  assert.equal(p.busy, true);
});
