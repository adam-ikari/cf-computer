import { DurableObject } from "cloudflare:workers";
import {
  type DurableObjectStorageLike,
  type WorkspaceBackend,
  type WorkspaceClient,
  getWorkspace,
  withWorkspace,
} from "@cloudflare/computer";
import { WorkerShellBackend } from "@cloudflare/computer/backends/worker-shell";
import { createGitClient } from "@cloudflare/computer/git";
import type { CheckContext, Suite } from "./suites/types.js";
import { fail, finalize, type Report } from "./report.js";
import { coreFsSuite } from "./suites/core-fs.js";
import { execSuite } from "./suites/exec.js";
import { toolsSuite } from "./suites/tools.js";
import { gitSuite } from "./suites/git.js";
import { runtimeSuite } from "./suites/runtime.js";
import { thinkSuite } from "./suites/think.js";

export { WorkspaceProxy, WorkspaceServiceProxy } from "@cloudflare/computer";

// 套件注册表：后续任务逐个 push。
export const suites: Suite[] = [coreFsSuite, execSuite, toolsSuite, gitSuite, runtimeSuite, thinkSuite];

function workspaceRef(ctx: DurableObjectState) {
  return { binding: "Tester", id: ctx.id.toString() };
}

function buildBackends(self: TesterBase): WorkspaceBackend[] {
  // `ctx`/`env` are `protected` on DurableObject, so reach them via the same
  // cast pattern used by the withWorkspace options callback below.
  const { ctx, env } = self as unknown as { ctx: DurableObjectState; env: Env };
  const backends: WorkspaceBackend[] = [];
  if (env.LOADER) {
    backends.push(
      new WorkerShellBackend({
        id: "shell",
        loader: env.LOADER,
        workspace: workspaceRef(ctx),
        ctx,
      }),
    );
  }
  // Task 9 会在此追加 container 后端（ENABLE_CONTAINER=1 时）
  return backends;
}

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
    backends: buildBackends(self),
    useThink: true,
    git: createGitClient(),
  };
}) {}
