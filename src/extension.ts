import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import * as vscode from "vscode";
import { Api, ApiError, Catalog, Server } from "./api";
import { ServerItem, ServersProvider } from "./tree";

const SECRET = "neckrez.apiKey";
const SITE = "https://neckrez.tech";

export function activate(context: vscode.ExtensionContext): void {
  const version: string = context.extension.packageJSON.version ?? "0.0.0";
  const config = () => vscode.workspace.getConfiguration("neckrez");
  const apiUrl = () => config().get<string>("apiUrl") || SITE;
  const getApi = async () => new Api(apiUrl(), await context.secrets.get(SECRET), version);

  const tree = new ServersProvider(getApi);
  const view = vscode.window.createTreeView("neckrez.servers", { treeDataProvider: tree, showCollapseAll: false });
  context.subscriptions.push(view);

  // Balance in the status bar
  const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 50);
  status.command = "neckrez.topUp";
  status.name = "Neckrez balance";
  context.subscriptions.push(status);

  async function updateBalance(): Promise<void> {
    if (!config().get<boolean>("showBalance", true)) {
      status.hide();
      return;
    }
    const api = await getApi();
    if (!api.hasKey) {
      status.hide();
      return;
    }
    try {
      const balance = await api.balance();
      status.text = `$(server) $${balance.toFixed(2)}`;
      status.tooltip = "Neckrez balance. Click to top up with crypto.";
      status.backgroundColor = balance < config().get<number>("lowBalanceWarning", 5)
        ? new vscode.ThemeColor("statusBarItem.warningBackground") : undefined;
      status.show();
    } catch {
      status.hide();
    }
  }

  function refreshAll(): void {
    tree.refresh();
    void updateBalance();
  }

  // Poll while something is changing, slower otherwise
  let timer: NodeJS.Timeout | undefined;
  const schedule = () => {
    if (timer) clearTimeout(timer);
    const idle = Math.max(30, config().get<number>("refreshInterval", 120)) * 1000;
    timer = setTimeout(() => {
      if (view.visible || tree.busy) refreshAll();
      schedule();
    }, tree.busy ? 5000 : idle);
  };
  schedule();
  context.subscriptions.push({ dispose: () => timer && clearTimeout(timer) });
  context.subscriptions.push(view.onDidChangeVisibility((e) => e.visible && refreshAll()));

  const pick = (item?: ServerItem): Server | undefined => item?.server ?? (view.selection[0] as ServerItem | undefined)?.server;

  async function run<T>(title: string, fn: (api: Api) => Promise<T>): Promise<T | undefined> {
    try {
      return await vscode.window.withProgress({ location: { viewId: "neckrez.servers" }, title }, async () => fn(await getApi()));
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (e instanceof ApiError && e.status === 402) {
        const top = await vscode.window.showErrorMessage(`Neckrez: ${msg}`, "Top Up");
        if (top) void vscode.commands.executeCommand("neckrez.topUp");
      } else {
        void vscode.window.showErrorMessage(`Neckrez: ${msg}`);
      }
      return undefined;
    } finally {
      refreshAll();
      schedule();
    }
  }

  const cmd = (id: string, fn: (...args: any[]) => unknown) => context.subscriptions.push(vscode.commands.registerCommand(id, fn));

  cmd("neckrez.setApiKey", async () => {
    const key = await vscode.window.showInputBox({
      title: "Neckrez API key",
      prompt: "Create one at neckrez.tech/dashboard/api-keys. It is stored in VS Code's secret storage.",
      placeHolder: "nek_...",
      password: true,
      ignoreFocusOut: true,
      validateInput: (v) => (v.trim().startsWith("nek_") ? undefined : "A Neckrez key starts with nek_"),
    });
    if (!key) return;
    try {
      await new Api(apiUrl(), key.trim(), version).servers();
    } catch (e) {
      const go = await vscode.window.showWarningMessage(`The key did not work: ${e instanceof Error ? e.message : e}`, "Save Anyway");
      if (!go) return;
    }
    await context.secrets.store(SECRET, key.trim());
    void vscode.window.showInformationMessage("Neckrez: API key saved.");
    refreshAll();
  });

  cmd("neckrez.removeApiKey", async () => {
    await context.secrets.delete(SECRET);
    void vscode.window.showInformationMessage("Neckrez: API key removed from this machine.");
    refreshAll();
  });

  cmd("neckrez.refresh", refreshAll);
  cmd("neckrez.openDashboard", () => vscode.env.openExternal(vscode.Uri.parse(`${SITE}/dashboard`)));
  cmd("neckrez.createApiKey", () => vscode.env.openExternal(vscode.Uri.parse(`${SITE}/dashboard/api-keys`)));
  cmd("neckrez.topUp", () => vscode.env.openExternal(vscode.Uri.parse(`${SITE}/dashboard/billing`)));
  cmd("neckrez.openDocs", () => vscode.env.openExternal(vscode.Uri.parse(`${SITE}/docs/sdk`)));

  cmd("neckrez.openInDashboard", (item?: ServerItem) => {
    const s = pick(item);
    if (s) void vscode.env.openExternal(vscode.Uri.parse(`${SITE}/dashboard/servers/${encodeURIComponent(s.id)}`));
  });

  cmd("neckrez.copyIp", async (item?: ServerItem) => {
    const s = pick(item);
    if (!s?.ip) return;
    await vscode.env.clipboard.writeText(s.ip);
    vscode.window.setStatusBarMessage(`Copied ${s.ip}`, 3000);
  });

  cmd("neckrez.ssh", (item?: ServerItem) => {
    const s = pick(item);
    if (!s?.ip) return;
    const user = s.login && s.login !== "Administrator" ? s.login : "root";
    const term = vscode.window.createTerminal({ name: `ssh ${s.name}`, iconPath: new vscode.ThemeIcon("remote") });
    term.show();
    term.sendText(`ssh ${user}@${s.ip}`);
  });

  for (const [id, action, verb] of [
    ["neckrez.start", "start", "Starting"],
    ["neckrez.stop", "stop", "Stopping"],
    ["neckrez.reboot", "reboot", "Rebooting"],
  ] as const) {
    cmd(id, async (item?: ServerItem) => {
      const s = pick(item);
      if (!s) return;
      if (action === "stop") {
        const ok = await vscode.window.showWarningMessage(`Stop ${s.name}? A stopped server is still billed while it exists.`, { modal: true }, "Stop");
        if (!ok) return;
      }
      await run(`${verb} ${s.name}…`, (api) => api.action(s.id, action));
    });
  }

  cmd("neckrez.rename", async (item?: ServerItem) => {
    const s = pick(item);
    if (!s) return;
    const name = await vscode.window.showInputBox({
      title: `Rename ${s.name}`,
      value: s.name,
      validateInput: (v) => (/^[A-Za-z0-9._-]{1,63}$/.test(v) ? undefined : "Up to 63 Latin letters, digits, dot, hyphen and underscore"),
    });
    if (!name || name === s.name) return;
    await run(`Renaming ${s.name}…`, (api) => api.rename(s.id, name));
  });

  cmd("neckrez.delete", async (item?: ServerItem) => {
    const s = pick(item);
    if (!s) return;
    const typed = await vscode.window.showInputBox({
      title: `Delete ${s.name}`,
      prompt: `This destroys the server and its disk. Billing stops. Type the server name to confirm.`,
      placeHolder: s.name,
      ignoreFocusOut: true,
    });
    if (typed !== s.name) {
      if (typed !== undefined) void vscode.window.showInformationMessage("Name did not match: nothing was deleted.");
      return;
    }
    await run(`Deleting ${s.name}…`, async (api) => {
      await api.remove(s.id);
      void vscode.window.showInformationMessage(`Neckrez: ${s.name} deleted.`);
    });
  });

  cmd("neckrez.createServer", async () => {
    const api = await getApi();
    if (!api.hasKey) {
      await vscode.commands.executeCommand("neckrez.setApiKey");
      if (!(await getApi()).hasKey) return;
    }
    let catalog: Catalog;
    try {
      catalog = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: "Loading the Neckrez catalogue…" }, () => api.catalog());
    } catch (e) {
      void vscode.window.showErrorMessage(`Neckrez: ${e instanceof Error ? e.message : e}`);
      return;
    }
    const steps = 5;

    // 1. provider
    const providers = (catalog.providers ?? []).filter((p) => p.available && p.live !== false);
    const prov = await vscode.window.showQuickPick(
      providers.map((p) => ({ label: p.name, description: p.id, id: p.id })),
      { title: `New server (1/${steps}): provider`, ignoreFocusOut: true },
    );
    if (!prov) return;

    // 2. location
    const plansHere = catalog.plans.filter((p) => p.provider === prov.id && p.available);
    const locCodes = new Set(plansHere.flatMap((p) => p.locations ?? []));
    const loc = await vscode.window.showQuickPick(
      catalog.locations.filter((l) => l.provider === prov.id && locCodes.has(l.code))
        .map((l) => ({ label: l.city, description: `${l.code}${l.country ? ` · ${l.country}` : ""}`, code: l.code })),
      { title: `New server (2/${steps}): location`, matchOnDescription: true, ignoreFocusOut: true },
    );
    if (!loc) return;

    // 3. plan
    const plan = await vscode.window.showQuickPick(
      plansHere.filter((p) => (p.locations ?? []).includes(loc.code))
        .sort((a, b) => a.price_month - b.price_month)
        .map((p) => ({
          label: p.id,
          description: `$${p.price_hour}/h · $${p.price_month}/mo`,
          detail: `${p.vcpu} vCPU · ${p.ram_gb} GB RAM · ${p.disk_gb} GB disk${p.product && p.product !== "vps" ? ` · ${p.product}` : ""}`,
          id: p.id,
        })),
      { title: `New server (3/${steps}): plan`, matchOnDetail: true, matchOnDescription: true, ignoreFocusOut: true },
    );
    if (!plan) return;

    // 4. OS
    const osItems = catalog.os_images.filter((o) => o.provider === prov.id)
      .flatMap((o) => o.versions.map((v) => ({ label: v.toLowerCase().includes(o.name.toLowerCase()) ? v : `${o.name} ${v}`, os: o.id, version: v })));
    const osPick = await vscode.window.showQuickPick(osItems, { title: `New server (4/${steps}): operating system`, ignoreFocusOut: true });
    if (!osPick) return;

    // 5. name and SSH key
    const name = await vscode.window.showInputBox({
      title: `New server (5/${steps}): name`,
      value: `${plan.id}-${loc.code.toLowerCase()}-${Math.random().toString(36).slice(2, 6)}`,
      validateInput: (v) => (/^[A-Za-z0-9._-]{1,63}$/.test(v) ? undefined : "Up to 63 Latin letters, digits, dot, hyphen and underscore"),
      ignoreFocusOut: true,
    });
    if (!name) return;

    const sshDir = path.join(os.homedir(), ".ssh");
    let keys: string[] = [];
    try {
      keys = fs.readdirSync(sshDir).filter((f) => f.endsWith(".pub"));
    } catch {
      /* no ~/.ssh */
    }
    const keyPick = await vscode.window.showQuickPick(
      [...keys.map((k) => ({ label: k, description: "~/.ssh", file: path.join(sshDir, k) })),
        { label: "No SSH key", description: "a root password is set; see it in the dashboard", file: "" }],
      { title: "SSH key", ignoreFocusOut: true },
    );
    if (!keyPick) return;

    const body: Record<string, unknown> = {
      name, plan_id: plan.id, location_code: loc.code, provider: prov.id, os_id: osPick.os, os_version: osPick.version,
    };
    if (keyPick.file) body.ssh_key = fs.readFileSync(keyPick.file, "utf8").trim();

    const confirm = await vscode.window.showInformationMessage(
      `Create ${name}: ${plan.id} in ${loc.label} (${prov.label}), ${plan.description}. The first hour is charged now.`,
      { modal: true }, "Create",
    );
    if (!confirm) return;

    const server = await run(`Creating ${name}…`, (a) => a.create(body));
    if (server) {
      void vscode.window.showInformationMessage(`Neckrez: ${name} is being created. It usually runs within a minute.`, "Open in Dashboard")
        .then((b) => b && vscode.commands.executeCommand("neckrez.openInDashboard", { server }));
    }
  });

  context.subscriptions.push(vscode.workspace.onDidChangeConfiguration((e) => e.affectsConfiguration("neckrez") && refreshAll()));
  context.subscriptions.push(context.secrets.onDidChange((e) => e.key === SECRET && refreshAll()));
  void updateBalance();
}

export function deactivate(): void {}
