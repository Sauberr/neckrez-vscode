// Minimal client for the Neckrez REST API used by the extension (global fetch, no dependencies).

export interface Server {
  id: string;
  name: string;
  provider: string;
  status: string;
  ip: string;
  ipv6?: string;
  login?: string;
  location?: { code: string; city?: string };
  os?: { name?: string; version?: string; app?: string };
  plan?: { id: string; vcpu?: number; ram_gb?: number; disk_gb?: number; price_month?: number; price_hour?: number };
  billing_mode?: string;
  created_at?: number;
}

export interface Plan {
  id: string;
  name?: string;
  provider: string;
  product?: string;
  vcpu: number;
  ram_gb: number;
  disk_gb: number;
  price_month: number;
  price_hour: number;
  locations: string[];
  available: boolean;
}

export interface Location {
  code: string;
  city: string;
  country?: string;
  provider: string;
}

export interface OSImage {
  id: string;
  name: string;
  versions: string[];
  provider: string;
}

export interface Catalog {
  plans: Plan[];
  locations: Location[];
  os_images: OSImage[];
  providers?: Array<{ id: string; name: string; available?: boolean; live?: boolean }>;
}

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export class Api {
  constructor(private readonly baseUrl: string, private readonly key: string | undefined, private readonly version: string) {}

  get hasKey(): boolean {
    return !!this.key;
  }

  async call<T>(method: string, path: string, body?: unknown, auth = true): Promise<T> {
    const headers: Record<string, string> = { Accept: "application/json", "User-Agent": `neckrez-vscode/${this.version}` };
    if (auth) {
      if (!this.key) throw new ApiError("No API key: run “Neckrez: Set API Key”", 401);
      headers.Authorization = `Bearer ${this.key}`;
    }
    if (body !== undefined) headers["Content-Type"] = "application/json";
    for (let attempt = 0; ; attempt++) {
      let res: Response;
      try {
        res = await fetch(this.baseUrl.replace(/\/+$/, "") + path, {
          method,
          headers,
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: AbortSignal.timeout(60_000),
        });
      } catch (e) {
        throw new ApiError(`Cannot reach ${this.baseUrl}: ${e instanceof Error ? e.message : String(e)}`, 0);
      }
      const text = await res.text();
      let data: { detail?: unknown } = {};
      try {
        data = text ? JSON.parse(text) : {};
      } catch {
        data = { detail: text.slice(0, 300) };
      }
      if (res.ok) return data as T;
      if (res.status === 429 && attempt < 3) {
        await new Promise((r) => setTimeout(r, 2 ** (attempt + 1) * 1000));
        continue;
      }
      const d = data.detail;
      let msg = Array.isArray(d) ? d.map((x) => (x && typeof x === "object" && "msg" in x ? String(x.msg) : String(x))).join("; ") : String(d ?? `HTTP ${res.status}`);
      const scope = res.headers.get("X-Required-Scope");
      if (scope) msg += ` (the key needs the “${scope}” permission)`;
      throw new ApiError(msg, res.status);
    }
  }

  catalog(): Promise<Catalog> {
    return this.call("GET", "/api/meta", undefined, false);
  }

  async servers(): Promise<Server[]> {
    return (await this.call<{ servers: Server[] }>("GET", "/api/v1/servers")).servers ?? [];
  }

  server(id: string): Promise<Server> {
    return this.call("GET", `/api/v1/servers/${encodeURIComponent(id)}`);
  }

  create(body: Record<string, unknown>): Promise<Server> {
    return this.call("POST", "/api/v1/servers", body);
  }

  action(id: string, action: "start" | "stop" | "reboot" | "swap-ip"): Promise<Server> {
    return this.call("POST", `/api/v1/servers/${encodeURIComponent(id)}/${action}`);
  }

  rename(id: string, name: string): Promise<Server> {
    return this.call("PATCH", `/api/v1/servers/${encodeURIComponent(id)}`, { name });
  }

  async remove(id: string): Promise<void> {
    await this.call("DELETE", `/api/v1/servers/${encodeURIComponent(id)}`);
  }

  async balance(): Promise<number> {
    return Number((await this.call<{ balance: number }>("GET", "/api/v1/billing")).balance ?? 0);
  }
}
