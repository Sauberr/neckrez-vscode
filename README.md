# Neckrez for VS Code

Manage your [Neckrez](https://neckrez.tech) servers without leaving the editor. Neckrez rents VPS, dedicated CPU, NVIDIA GPU and bare metal servers billed by the hour and paid in crypto.

## Features

- **Servers view** in the activity bar: name, status, IP, location, plan and price for each server.
- **Connect over SSH** with one click. It opens a terminal with `ssh root@<ip>`.
- **Create a server** in five steps: provider, location, plan (with hourly and monthly prices), OS, name. You can pick an SSH key from `~/.ssh`.
- **Start, stop, reboot, rename and delete** from the context menu. Deleting asks you to type the server name.
- **Copy the IP**, or open the server in the dashboard.
- **Balance in the status bar**, highlighted when it runs low. Click it to top up.
- The list refreshes on its own, every few seconds while a server is starting or rebooting.

## Getting started

1. Create an API key at [neckrez.tech/dashboard/api-keys](https://neckrez.tech/dashboard/api-keys). A read-only key is enough to browse. Creating and deleting servers needs the deploy and destroy permissions.
2. Open the Neckrez view in the activity bar and click **Set API Key**.
3. The key is kept in VS Code's secret storage (the OS keychain). It is never written to settings files.

## Commands

| Command | |
|---|---|
| `Neckrez: Set API Key` / `Remove API Key` | Connect or disconnect the account |
| `Neckrez: Create Server` | Step-by-step wizard with live prices |
| `Neckrez: Refresh` | Reload the server list |
| `Neckrez: Top Up Balance` | Open billing to top up with crypto |
| `Neckrez: Open Dashboard` / `Open Docs` | |

## Settings

| Setting | Default | |
|---|---|---|
| `neckrez.refreshInterval` | `120` | Seconds between refreshes while the view is open |
| `neckrez.showBalance` | `true` | Balance in the status bar |
| `neckrez.lowBalanceWarning` | `5` | Highlight the balance below this many dollars |
| `neckrez.apiUrl` | `https://neckrez.tech` | API base URL |

## Related

- [neckrez-cli](https://github.com/Sauberr/neckrez-cli): the same from the terminal
- SDKs: [Python](https://pypi.org/project/neckrez/), [JavaScript and TypeScript](https://www.npmjs.com/package/neckrez)
- [GitHub Action](https://github.com/Sauberr/neckrez-action): a server for one CI job
- [MCP server](https://neckrez.tech/docs/mcp): let an AI assistant manage servers
- All tools: [neckrez.tech/docs/sdk](https://neckrez.tech/docs/sdk)

## License

MIT
