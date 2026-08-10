import type { WorkspaceClient } from "@cloudflare/computer";
import type { CheckResult } from "../report.js";

export interface CheckContext {
  workspace: WorkspaceClient;
  env: Env;
  runner: "local" | "cloud";
}

export type Check = (ctx: CheckContext) => Promise<CheckResult>;

export interface Suite {
  name: string;
  checks: Array<{ name: string; run: Check }>;
}
