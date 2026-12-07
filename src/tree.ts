import * as vscode from "vscode";
import { Api, ApiError, Server } from "./api";

const STATUS_ICON: Record<string, [string, string]> = {
  running: ["vm-running", "testing.iconPassed"],
  installing: ["loading~spin", "charts.yellow"],
  rebooting: ["loading~spin", "charts.yellow"],
  archiving: ["loading~spin", "charts.yellow"],
  stopped: ["vm-outline", "disabledForeground"],
  suspended: ["warning", "problemsWarningIcon.foreground"],
};

export class ServerItem extends vscode.TreeItem {
  constructor(readonly server: Server) {
    super(server.name, vscode.TreeItemCollapsibleState.None);
    const s = server;
    const [icon, color] = STATUS_ICON[s.status] ?? ["vm", "foreground"];
    this.iconPath = new vscode.ThemeIcon(icon, new vscode.ThemeColor(color));
    this.description = [s.ip || s.status, s.location?.code].filter(Boolean).join(" · ");
    const plan = s.plan;
    const md = new vscode.MarkdownString(undefined, true);
    md.appendMarkdown(`**${s.name}** — ${s.status}\n\n`);
    if (s.ip) md.appendMarkdown(`IPv4: \`${s.ip}\`  \n`);
    if (s.ipv6) md.appendMarkdown(`IPv6: \`${s.ipv6}\`  \n`);
    if (plan) {
      md.appendMarkdown(`Plan: ${plan.id}${plan.vcpu ? ` · ${plan.vcpu} vCPU` : ""}${plan.ram_gb ? ` · ${plan.ram_gb} GB RAM` : ""}${plan.disk_gb ? ` · ${plan.disk_gb} GB disk` : ""}  \n`);
      if (plan.price_hour) md.appendMarkdown(`Price: $${plan.price_hour}/hour${plan.price_month ? ` ($${plan.price_month}/month)` : ""}  \n`);
    }
    if (s.location) md.appendMarkdown(`Location: ${s.location.city ?? ""} (${s.location.code}) on ${s.provider}  \n`);
    if (s.os?.name) md.appendMarkdown(`OS: ${s.os.name} ${s.os.version ?? ""}  \n`);
    this.tooltip = md;
    this.contextValue = `server.${s.status}${s.ip ? ".ip" : ""}`;
    this.id = s.id;
  }
}

class MessageItem extends vscode.TreeItem {
  constructor(label: string, icon: string, command?: vscode.Command) {
    super(label, vscode.TreeItemCollapsibleState.None);
    this.iconPath = new vscode.ThemeIcon(icon);
    this.command = command;
    this.contextValue = "message";
  }
}

export class ServersProvider implements vscode.TreeDataProvider<vscode.TreeItem> {
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this.changed.event;
  servers: Server[] = [];

  constructor(private readonly api: () => Promise<Api>) {}

  refresh(): void {
    this.changed.fire();
  }

  getTreeItem(item: vscode.TreeItem): vscode.TreeItem {
    return item;
  }

  async getChildren(): Promise<vscode.TreeItem[]> {
    const api = await this.api();
    if (!api.hasKey) {
      // The welcome view (package.json viewsWelcome) is shown when the tree is empty.
      this.servers = [];
      await vscode.commands.executeCommand("setContext", "neckrez.hasKey", false);
      return [];
    }
    await vscode.commands.executeCommand("setContext", "neckrez.hasKey", true);
    try {
      this.servers = await api.servers();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (e instanceof ApiError && e.status === 401) {
        return [new MessageItem(`API key rejected: ${msg}`, "error", { command: "neckrez.setApiKey", title: "Set API Key" })];
      }
      return [new MessageItem(msg, "error", { command: "neckrez.refresh", title: "Retry" })];
    }
    if (!this.servers.length) {
      return [new MessageItem("No servers yet. Create one…", "add", { command: "neckrez.createServer", title: "Create Server" })];
    }
    return this.servers.map((s) => new ServerItem(s));
  }

  get busy(): boolean {
    return this.servers.some((s) => ["installing", "rebooting", "archiving"].includes(s.status));
  }
}
