import { DurableObject } from "cloudflare:workers";
import {
  type DurableObjectStorageLike,
  type WorkspaceBackend,
  type WorkspaceClient,
  getWorkspace,
  withWorkspace,
} from "@cloudflare/computer";
import { createGitClient } from "@cloudflare/computer/git";
import type { CheckContext, Suite } from "./suites/types.js";
import { fail, finalize, type Report } from "./report.js";
import { coreFsSuite } from "./suites/core-fs.js";

export { WorkspaceProxy, WorkspaceServiceProxy } from "@cloudflare/computer";

// 套件注册表：后续任务逐个 push。
export const suites: Suite[] = [coreFsSuite];

function cleanScratch(ws: WorkspaceClient): Promise<void> {
  return ws.fs.rm("/t", { recursive: true, force: true }).catch(() => {});
}

class TesterBase extends DurableObject<Env> {
  #lastReport: Report | null = null;

  async runSuite(names: string[], opts: { runner: "local" | "cloud" }): Promise<Report> {
    const ws = await getWorkspace(this as unknown as Parameters<typeof getWorkspace>[0]);
    const ctx: CheckContext = { workspace: ws, env: this.env, runner: opts.runner };
    const selected = suites.filter((s) => names.length === 0 || names.includes(s.name));
    const results: Report["results"] = [];

    for (const suite of selected) {
      await cleanScratch(ws);
      for (const check of suite.checks) {
        try {
          results.push(await check.run(ctx));
        } catch (err) {
          results.push(
            fail(suite.name, check.name, err instanceof Error ? err.message : String(err)),
          );
        }
      }
    }

    const report = finalize(new Date().toISOString(), opts.runner, results);
    this.#lastReport = report;
    return report;
  }

  async getReport(): Promise<Report | null> {
    return this.#lastReport;
  }
}

export class Tester extends withWorkspace(TesterBase, (self) => {
  const { ctx } = self as unknown as { ctx: DurableObjectState };
  return {
    storage: ctx.storage as DurableObjectStorageLike,
    backends: [] as WorkspaceBackend[],
    useThink: true,
    git: createGitClient(),
  };
}) {}
