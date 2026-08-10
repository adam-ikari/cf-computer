# Cloudflare Computer 能力验证工作台 实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 搭建一个 Cloudflare Worker 能力验证工作台，通过 `/test` 接口对 `@cloudflare/computer` 库的 fs / exec / git / tools / runtime / think / container 能力做可重复的自动化检查，输出 pass/fail/skip JSON 报告，并完成本地 + 云端两次全量测试。

**Architecture:** 一个 Durable Object `Tester` 持有 `@cloudflare/computer` 的 Workspace（SQLite VFS + 可插拔执行后端）。Worker 入口把 `/test` 路由到 DO 的 `runSuite()` RPC 方法，每个检查项是独立函数（try/catch 隔离），结果汇总为报告。检查套件按能力分组放在 `src/suites/`。

**Tech Stack:** TypeScript、Cloudflare Workers / Durable Objects（wrangler 4.120）、`@cloudflare/computer`（0.1.1）、`@cloudflare/think`（仅套件探测，不引入）、`ai` v7、`zod`、`isomorphic-git`。

## Global Constraints

- 库为 **PREVIEW ONLY**（`@cloudflare/computer` 0.1.1），API 可能变更；若编译或运行报错与计划不符，以实际报错为准并记录为发现项。
- 本机**无 Docker**：container 后端本地不可跑，只做云端验证；本地运行时对应检查项须返回 `skip` 而非崩溃。
- 本地开发不要求登录；`wrangler dev` 可在未认证下运行。`think` 套件的 `model-ping` 检查未认证时返回 `fail`（这是预期发现）。
- wrangler 需要 `nodejs_compat`；worker-shell 后端额外需要 `experimental` + Worker Loader binding（`LOADER`）。
- git 只支持 `https://` URL；`workspace.git.clone` 默认浅克隆（depth 1）。
- 每个检查项独立 `try/catch`，单项失败不得中断整轮；依赖缺失返回 `skip`。
- 报告格式固定：`{ ts, runner: "local"|"cloud", results: [{suite,name,status,detail}], summary: {pass,fail,skip} }`。
- 所有 `/t` 下的文件是临时测试文件，`runSuite` 在每个套件执行前先 `rm -rf /t` 清理，保证可重复运行。

---

### Task 1: 项目脚手架

**Files:**
- Create: `package.json`
- Create: `tsconfig.json`
- Create: `src/env.d.ts`
- Create: `src/index.ts`（最小占位）
- Create: `wrangler.jsonc`
- Create: `.gitignore`

**Interfaces:**
- Produces: `Env` 全局接口（`Tester`、`LOADER`、`AI?`、`ENABLE_CONTAINER`）；`npm run dev` 可启动。

- [ ] **Step 1: 创建 `package.json`**

```json
{
  "name": "cf-computer-capability-test",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "wrangler dev",
    "deploy": "wrangler deploy",
    "typecheck": "tsc --noEmit",
    "test:local": "./script/test.sh"
  },
  "dependencies": {
    "@cloudflare/computer": "^0.1.1",
    "ai": "^7.0.0",
    "isomorphic-git": "^1.38.3",
    "zod": "^4.4.3"
  },
  "devDependencies": {
    "@cloudflare/workers-types": "^4.20260616.1",
    "typescript": "^6.0.3",
    "wrangler": "^4.120.0"
  }
}
```

- [ ] **Step 2: 创建 `tsconfig.json`**

```json
{
  "compilerOptions": {
    "target": "esnext",
    "lib": ["esnext"],
    "module": "esnext",
    "moduleResolution": "bundler",
    "types": ["@cloudflare/workers-types"],
    "esModuleInterop": true,
    "forceConsistentCasingInFileNames": true,
    "strict": true,
    "skipLibCheck": true,
    "resolveJsonModule": true,
    "isolatedModules": true,
    "noEmit": true
  },
  "include": ["src/**/*.ts"]
}
```

- [ ] **Step 3: 创建 `src/env.d.ts`**

```ts
interface Env {
  Tester: DurableObjectNamespace<import("./tester.js").Tester>;
  LOADER: WorkerLoader;
  AI?: Ai;
  ENABLE_CONTAINER: string;
}
```

- [ ] **Step 4: 创建 `src/index.ts`（占位，Task 2 替换）**

```ts
export default {
  async fetch(request: Request): Promise<Response> {
    return new Response("Cloudflare Computer capability test worker\n", {
      headers: { "content-type": "text/plain" },
    });
  },
} satisfies ExportedHandler<Env>;
```

- [ ] **Step 5: 创建 `wrangler.jsonc`（Task 4 才加 loader）**

```jsonc
{
  "$schema": "node_modules/wrangler/config-schema.json",
  "name": "cf-computer-capability-test",
  "main": "src/index.ts",
  "compatibility_date": "2026-07-26",
  "compatibility_flags": ["nodejs_compat"],
  "vars": { "ENABLE_CONTAINER": "0" },
  "durable_objects": {
    "bindings": [{ "name": "Tester", "class_name": "Tester" }]
  },
  "migrations": [{ "tag": "v1", "new_sqlite_classes": ["Tester"] }]
}
```

- [ ] **Step 6: 创建 `.gitignore`**

```
node_modules/
.wrangler/
```

- [ ] **Step 7: 安装依赖**

Run: `npm install`
Expected: 安装成功，无致命错误。

- [ ] **Step 8: 验证类型检查**

Run: `npm run typecheck`
Expected: 无报错。（`src/env.d.ts` 引用的 `./tester.js` 尚不存在，若 TS 报模块不存在，先删掉 `import("./tester.js")` 的泛型，改为 `DurableObjectNamespace`，Task 2 再加回。）

- [ ] **Step 9: 验证 dev 启动**

Run: `npx wrangler dev --port 8787`（后台），然后 `curl http://127.0.0.1:8787/`
Expected: 返回 usage 文本；进程无崩溃。

- [ ] **Step 10: Commit**

```bash
git add -A
git commit -m "chore: scaffold worker project"
```

---

### Task 2: Tester DO + 报告核心 + 路由

**Files:**
- Create: `src/report.ts`
- Create: `src/suites/types.ts`
- Create: `src/tester.ts`
- Create: `script/test.sh`
- Modify: `src/index.ts`（完整路由）
- Modify: `src/env.d.ts`（恢复 DO 泛型）

**Interfaces:**
- Consumes: Task 1 的 `Env`。
- Produces:
  - `report.ts`：`type CheckStatus`, `interface CheckResult`, `interface Report`, `pass(suite,name,detail?)`, `fail(suite,name,detail)`, `skip(suite,name,detail)`, `finalize(report)`。
  - `suites/types.ts`：`interface CheckContext { workspace: Workspace; env: Env; runner: "local"|"cloud" }`, `type Check = (ctx) => Promise<CheckResult>`, `interface Suite { name: string; checks: { name: string; run: Check }[] }`。
  - `tester.ts`：`export class Tester extends withWorkspace(...)`，RPC 方法 `runSuite(names: string[], opts: { runner: "local"|"cloud" }): Promise<Report>` 和 `getReport(): Promise<Report|null>`。导出常量 `suites: Suite[]`（目前为空数组）。
  - `index.ts`：`GET /` usage、`GET /test?suite=<a,b|all>`、`GET /report`。
  - `script/test.sh`：`./script/test.sh [suite[,suite...]]`，启动 dev、curl 报告、退出时清理。

- [ ] **Step 1: 创建 `src/report.ts`**

```ts
export type CheckStatus = "pass" | "fail" | "skip";

export interface CheckResult {
  suite: string;
  name: string;
  status: CheckStatus;
  detail: string;
}

export interface Report {
  ts: string;
  runner: "local" | "cloud";
  results: CheckResult[];
  summary: { pass: number; fail: number; skip: number };
}

export function pass(suite: string, name: string, detail = ""): CheckResult {
  return { suite, name, status: "pass", detail };
}

export function fail(suite: string, name: string, detail: string): CheckResult {
  return { suite, name, status: "fail", detail };
}

export function skip(suite: string, name: string, detail: string): CheckResult {
  return { suite, name, status: "skip", detail };
}

export function finalize(
  ts: string,
  runner: "local" | "cloud",
  results: CheckResult[],
): Report {
  const summary = { pass: 0, fail: 0, skip: 0 };
  for (const r of results) summary[r.status]++;
  return { ts, runner, results, summary };
}
```

- [ ] **Step 2: 创建 `src/suites/types.ts`**

```ts
import type { Workspace } from "@cloudflare/computer";
import type { CheckResult } from "../report.js";

export interface CheckContext {
  workspace: Workspace;
  env: Env;
  runner: "local" | "cloud";
}

export type Check = (ctx: CheckContext) => Promise<CheckResult>;

export interface Suite {
  name: string;
  checks: Array<{ name: string; run: Check }>;
}
```

- [ ] **Step 3: 创建 `src/tester.ts`**

```ts
import { type WorkspaceBackend, Workspace, getWorkspace, withWorkspace } from "@cloudflare/computer";
import { createGitClient } from "@cloudflare/computer/git";
import type { CheckContext, Suite } from "./suites/types.js";
import { fail, finalize, type Report } from "./report.js";

export { WorkspaceProxy, WorkspaceServiceProxy } from "@cloudflare/computer";

// 套件注册表：后续任务逐个 push。
export const suites: Suite[] = [];

function cleanScratch(ws: Workspace): Promise<void> {
  return ws.fs.rm("/t", { recursive: true, force: true }).catch(() => {});
}

class TesterBase extends DurableObject<Env> {
  #lastReport: Report | null = null;

  async runSuite(names: string[], opts: { runner: "local" | "cloud" }): Promise<Report> {
    const ws = getWorkspace(this);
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

export class Tester extends withWorkspace(TesterBase, (self) => ({
  storage: self.ctx.storage,
  backends: [] as WorkspaceBackend[],
  useThink: true,
  git: createGitClient(),
})) {}
```

- [ ] **Step 4: 创建 `script/test.sh`**

```bash
#!/usr/bin/env bash
set -euo pipefail

PORT="${PORT:-8787}"
BASE="http://127.0.0.1:${PORT}"
LOG=".wrangler-dev.log"
SUITE="${1:-all}"

cleanup() {
  if [[ -n "${DEV_PID:-}" ]]; then kill "$DEV_PID" 2>/dev/null || true; fi
}
trap cleanup EXIT

echo ">> starting wrangler dev on :$PORT (suite=$SUITE)"
npx wrangler dev --port "$PORT" >"$LOG" 2>&1 &
DEV_PID=$!

for _ in $(seq 1 90); do
  if curl -sf "$BASE/" >/dev/null 2>&1; then break; fi
  if ! kill -0 "$DEV_PID" 2>/dev/null; then
    echo "!! wrangler dev exited:"; tail -40 "$LOG"; exit 1
  fi
  sleep 1
done

echo ">> running suite: $SUITE"
curl -sf "$BASE/test?suite=$SUITE" | node -e '
  let s = ""; process.stdin.on("data", (c) => (s += c)); process.stdin.on("end", () => {
    const r = JSON.parse(s);
    console.log(`summary: pass=${r.summary.pass} fail=${r.summary.fail} skip=${r.summary.skip}`);
    for (const x of r.results) console.log(`  [${x.status}] ${x.suite}/${x.name}: ${x.detail}`);
  });
'
echo ">> done"
```

- [ ] **Step 5: 替换 `src/index.ts` 为完整路由**

```ts
import { Tester } from "./tester.js";

export { Tester };

function isLocalHost(url: string): boolean {
  const u = new URL(url);
  return u.hostname === "127.0.0.1" || u.hostname === "localhost";
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const stub = env.Tester.get(env.Tester.idFromName("tester"));

    if (url.pathname === "/") {
      return new Response(
        [
          "Cloudflare Computer 能力验证工作台",
          "",
          "  GET /test?suite=core-fs,exec,git,tools,runtime,think,container",
          "  GET /test?suite=all",
          "  GET /report",
        ].join("\n"),
        { headers: { "content-type": "text/plain" } },
      );
    }

    if (url.pathname === "/test") {
      const suiteParam = url.searchParams.get("suite") ?? "all";
      const names = suiteParam === "all" ? [] : suiteParam.split(",").map((s) => s.trim());
      const report = await stub.runSuite(names, { runner: isLocalHost(request.url) ? "local" : "cloud" });
      return Response.json(report);
    }

    if (url.pathname === "/report") {
      return Response.json(await stub.getReport());
    }

    return new Response("not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
```

- [ ] **Step 6: 恢复 `src/env.d.ts` 的 DO 泛型**

```ts
interface Env {
  Tester: DurableObjectNamespace<import("./tester.js").Tester>;
  LOADER: WorkerLoader;
  AI?: Ai;
  ENABLE_CONTAINER: string;
}
```

- [ ] **Step 7: 类型检查**

Run: `npm run typecheck`
Expected: 无报错。

- [ ] **Step 8: 运行验证**

Run: `chmod +x script/test.sh && ./script/test.sh all`
Expected: 打印 `summary: pass=0 fail=0 skip=0`（还没有套件）；worker 正常启动。

- [ ] **Step 9: Commit**

```bash
git add -A
git commit -m "feat: tester DO, report core, /test routing, test.sh"
```

---

### Task 3: core-fs 套件

**Files:**
- Create: `src/suites/core-fs.ts`
- Modify: `src/tester.ts`（注册套件）

**Interfaces:**
- Consumes: `suite` 结构、`pass/fail`、`CheckContext.workspace`。
- Produces: `coreFsSuite: Suite`，名 `"core-fs"`，4 个检查项：`write+read roundtrip`、`mkdir+readdir`、`rm recursive`、`grep`。

- [ ] **Step 1: 创建 `src/suites/core-fs.ts`**

```ts
import type { Suite } from "./types.js";
import { fail, pass } from "../report.js";

export const coreFsSuite: Suite = {
  name: "core-fs",
  checks: [
    {
      name: "write+read roundtrip",
      run: async ({ workspace }) => {
        const fs = workspace.fs;
        await fs.mkdir("/t", { recursive: true });
        await fs.writeFile("/t/hello.txt", "hello world\n");
        const out = await fs.readFile("/t/hello.txt", "utf8");
        return out === "hello world\n"
          ? pass("core-fs", "write+read roundtrip", `roundtrip ok, ${out.length} bytes`)
          : fail("core-fs", "write+read roundtrip", `mismatch: ${JSON.stringify(out)}`);
      },
    },
    {
      name: "mkdir+readdir",
      run: async ({ workspace }) => {
        const fs = workspace.fs;
        await fs.mkdir("/t/a/b", { recursive: true });
        await fs.writeFile("/t/a/b/deep.txt", "x");
        const top = await fs.readdir("/t/a");
        const names = top.map((e) => e.name).sort();
        return names.join(",") === "b"
          ? pass("core-fs", "mkdir+readdir", `readdir /t/a -> ${names.join(",")}`)
          : fail("core-fs", "mkdir+readdir", `got: ${names.join(",")}`);
      },
    },
    {
      name: "rm recursive",
      run: async ({ workspace }) => {
        const fs = workspace.fs;
        await fs.mkdir("/t/r1/r2", { recursive: true });
        await fs.writeFile("/t/r1/r2/file.txt", "y");
        await fs.rm("/t/r1", { recursive: true, force: true });
        try {
          await fs.stat("/t/r1");
          return fail("core-fs", "rm recursive", "path still exists after rm -r");
        } catch {
          return pass("core-fs", "rm recursive", "path gone after rm -r");
        }
      },
    },
    {
      name: "grep",
      run: async ({ workspace }) => {
        const fs = workspace.fs;
        await fs.writeFile("/t/data.txt", "alpha\nbeta\ngamma\n");
        const matches = await fs.grep("beta", "/t/data.txt");
        return matches.length >= 1
          ? pass("core-fs", "grep", `matched ${matches.length} line(s)`)
          : fail("core-fs", "grep", "no match found");
      },
    },
  ],
};
```

- [ ] **Step 2: 在 `src/tester.ts` 注册套件**

在文件顶部 import 后：

```ts
import { coreFsSuite } from "./suites/core-fs.js";

// 套件注册表
export const suites: Suite[] = [coreFsSuite];
```

- [ ] **Step 3: 类型检查**

Run: `npm run typecheck`
Expected: 无报错。

- [ ] **Step 4: 运行验证**

Run: `./script/test.sh core-fs`
Expected: 4 项全部 `pass`。任何 `fail` 记录到发现清单（可能是 Preview 库 bug）。

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "feat: core-fs suite"
```

---

### Task 4: exec 套件 + worker-shell 后端

**Files:**
- Modify: `wrangler.jsonc`（加 `experimental` + `worker_loaders`）
- Modify: `src/tester.ts`（`buildBackends` 用 `WorkerShellBackend`）
- Create: `src/suites/exec.ts`
- Modify: `src/env.d.ts`（`LOADER` 已声明，无需改）

**Interfaces:**
- Consumes: `WorkerShellBackend` from `@cloudflare/computer/backends/worker-shell`；`WorkspaceBackend`。
- Produces: `execSuite: Suite`，名 `"exec"`，检查项 `echo`/`ls`/`grep`/`sed`/`awk`/`jq`/`sort`/`find`。

> 风险提示：worker-shell 后端依赖 Worker Loaders（`env.LOADER`）。若 `wrangler dev` 本地不支持该 binding，`exec` 套件在本地会全部 `fail`/报连接错误 —— 这正是本次调查要找的发现之一，如实记录，改为云端验证。

- [ ] **Step 1: 更新 `wrangler.jsonc`**

把 `compatibility_flags` 改为 `["nodejs_compat", "experimental"]`，并在 `vars` 后加：

```jsonc
"worker_loaders": [{ "binding": "LOADER" }],
```

- [ ] **Step 2: 更新 `src/tester.ts`**

把 `backends: [] as WorkspaceBackend[]` 改为通过 `buildBackends(self)` 构造：

```ts
import {
  type WorkspaceBackend,
  Workspace,
  getWorkspace,
  withWorkspace,
} from "@cloudflare/computer";
import { WorkerShellBackend } from "@cloudflare/computer/backends/worker-shell";
import jqModule from "@cloudflare/computer/shell/jq";

function workspaceRef(ctx: DurableObjectState) {
  return { binding: "Tester", id: ctx.id.toString() };
}

function buildBackends(self: TesterBase): WorkspaceBackend[] {
  const backends: WorkspaceBackend[] = [];
  if (self.env.LOADER) {
    backends.push(
      new WorkerShellBackend({
        id: "shell",
        loader: self.env.LOADER,
        workspace: workspaceRef(self.ctx),
        ctx: self.ctx,
        commands: [jqModule],
      }),
    );
  }
  // Task 9 会在此追加 container 后端（ENABLE_CONTAINER=1 时）
  return backends;
}
```

并把 `withWorkspace` 的 options 里 `backends` 改为：

```ts
export class Tester extends withWorkspace(TesterBase, (self) => ({
  storage: self.ctx.storage,
  backends: buildBackends(self),
  useThink: true,
  git: createGitClient(),
})) {}
```

- [ ] **Step 3: 创建 `src/suites/exec.ts`**

```ts
import type { Suite } from "./types.js";
import type { Workspace } from "@cloudflare/computer";
import { fail, pass } from "../report.js";

async function run(workspace: Workspace, command: string) {
  const handle = await workspace.runtime.exec(command, { encoding: "utf8", backend: "shell" });
  return await handle.result();
}

function expectOut(suiteName: string, name: string, out: string, want: string) {
  return out.trim() === want
    ? pass(suiteName, name, `stdout: ${JSON.stringify(out.trim())}`)
    : fail(suiteName, name, `want ${JSON.stringify(want)}, got ${JSON.stringify(out.trim())}`);
}

export const execSuite: Suite = {
  name: "exec",
  checks: [
    {
      name: "echo",
      run: async ({ workspace }) => {
        const r = await run(workspace, "echo hello");
        if (r.exitCode !== 0) return fail("exec", "echo", `exit ${r.exitCode}: ${r.stderr}`);
        return expectOut("exec", "echo", r.stdout, "hello");
      },
    },
    {
      name: "ls",
      run: async ({ workspace }) => {
        await workspace.fs.writeFile("/t/ls-probe.txt", "x");
        const r = await run(workspace, "ls /t");
        if (r.exitCode !== 0) return fail("exec", "ls", `exit ${r.exitCode}: ${r.stderr}`);
        return r.stdout.includes("ls-probe.txt")
          ? pass("exec", "ls", `ls /t -> ${r.stdout.trim()}`)
          : fail("exec", "ls", `ls-probe.txt missing: ${r.stdout}`);
      },
    },
    {
      name: "grep",
      run: async ({ workspace }) => {
        await workspace.fs.writeFile("/t/g.txt", "one\ntwo\n");
        const r = await run(workspace, "grep two /t/g.txt");
        if (r.exitCode !== 0) return fail("exec", "grep", `exit ${r.exitCode}: ${r.stderr}`);
        return expectOut("exec", "grep", r.stdout, "two");
      },
    },
    {
      name: "sed",
      run: async ({ workspace }) => {
        const r = await run(workspace, `echo "a b c" | sed 's/a/X/'`);
        if (r.exitCode !== 0) return fail("exec", "sed", `exit ${r.exitCode}: ${r.stderr}`);
        return expectOut("exec", "sed", r.stdout, "X b c");
      },
    },
    {
      name: "awk",
      run: async ({ workspace }) => {
        const r = await run(workspace, `echo "1 2 3" | awk '{print $1+$2}'`);
        if (r.exitCode !== 0) return fail("exec", "awk", `exit ${r.exitCode}: ${r.stderr}`);
        return expectOut("exec", "awk", r.stdout, "3");
      },
    },
    {
      name: "jq",
      run: async ({ workspace }) => {
        const r = await run(workspace, `echo '{"a":1}' | jq .a`);
        if (r.exitCode !== 0) return fail("exec", "jq", `exit ${r.exitCode}: ${r.stderr}`);
        return expectOut("exec", "jq", r.stdout, "1");
      },
    },
    {
      name: "sort",
      run: async ({ workspace }) => {
        const r = await run(workspace, `printf "b\\na\\n" | sort`);
        if (r.exitCode !== 0) return fail("exec", "sort", `exit ${r.exitCode}: ${r.stderr}`);
        return expectOut("exec", "sort", r.stdout, "a\nb");
      },
    },
    {
      name: "find",
      run: async ({ workspace }) => {
        await workspace.fs.writeFile("/t/find-probe.txt", "x");
        const r = await run(workspace, "find /t -name find-probe.txt");
        if (r.exitCode !== 0) return fail("exec", "find", `exit ${r.exitCode}: ${r.stderr}`);
        return r.stdout.includes("find-probe.txt")
          ? pass("exec", "find", r.stdout.trim())
          : fail("exec", "find", `not found: ${r.stdout}`);
      },
    },
  ],
};
```

- [ ] **Step 4: 注册 exec 套件**

在 `src/tester.ts`：

```ts
import { execSuite } from "./suites/exec.js";

export const suites: Suite[] = [coreFsSuite, execSuite];
```

- [ ] **Step 5: 类型检查**

Run: `npm run typecheck`
Expected: 无报错。

- [ ] **Step 6: 运行验证**

Run: `./script/test.sh exec`
Expected: 记录每个命令 pass/fail。**重点观察**：Worker Loaders 本地是否可用、just-bash 对 8 个命令的支持情况。把结果写进 Task 10 的发现清单。

- [ ] **Step 7: Commit**

```bash
git add -A
git commit -m "feat: exec suite + worker-shell backend"
```

---

### Task 5: tools 套件

**Files:**
- Create: `src/suites/tools.ts`
- Modify: `src/tester.ts`（注册套件）

**Interfaces:**
- Consumes: `createAITools` from `@cloudflare/computer/tools`。
- Produces: `toolsSuite: Suite`，名 `"tools"`，检查项 `createAITools keys`、`tool schema shape`。

- [ ] **Step 1: 创建 `src/suites/tools.ts`**

```ts
import type { Suite } from "./types.js";
import { fail, pass } from "../report.js";
import { createAITools } from "@cloudflare/computer/tools";

export const toolsSuite: Suite = {
  name: "tools",
  checks: [
    {
      name: "createAITools keys",
      run: async ({ workspace }) => {
        const tools = createAITools({
          workspace,
          shell: {
            defaultBackend: "shell",
            backends: { shell: { description: "just-bash in a Dynamic Worker" } },
          },
        });
        const keys = Object.keys(tools).sort();
        const missing = ["edit", "exec", "ls", "read", "write"].filter((k) => !keys.includes(k));
        return missing.length === 0
          ? pass("tools", "createAITools keys", `tools: ${keys.join(",")}`)
          : fail("tools", "createAITools keys", `missing: ${missing.join(",")}; got: ${keys.join(",")}`);
      },
    },
    {
      name: "tool schema shape",
      run: async ({ workspace }) => {
        const tools = createAITools({ workspace }) as Record<string, unknown>;
        const read = tools.read as { description?: unknown; parameters?: { schema?: unknown } } | undefined;
        const ok =
          !!read &&
          typeof read.description === "string" &&
          !!read.parameters &&
          typeof read.parameters.schema === "object";
        return ok
          ? pass("tools", "tool schema shape", `read.description + parameters.schema present`)
          : fail("tools", "tool schema shape", `malformed tool: ${JSON.stringify(read).slice(0, 160)}`);
      },
    },
  ],
};
```

- [ ] **Step 2: 注册套件**

```ts
import { toolsSuite } from "./suites/tools.js";

export const suites: Suite[] = [coreFsSuite, execSuite, toolsSuite];
```

- [ ] **Step 3: 类型检查 + 运行**

Run: `npm run typecheck && ./script/test.sh tools`
Expected: 两项均 `pass`。

- [ ] **Step 4: Commit**

```bash
git add -A
git commit -m "feat: tools suite (createAITools)"
```

---

### Task 6: git 套件

**Files:**
- Modify: `src/tester.ts`（git 工厂已在 Task 2 配置，仅注册套件）
- Create: `src/suites/git.ts`

**Interfaces:**
- Consumes: `workspace.git`（`clone`/`status`/`log`/`diff`）、`workspace.fs`。
- Produces: `gitSuite: Suite`，名 `"git"`，检查项 `clone shallow https`、`status clean`、`log has commits`、`diff after edit`。

- [ ] **Step 1: 创建 `src/suites/git.ts`**

```ts
import type { Suite } from "./types.js";
import { fail, pass } from "../report.js";

const REPO_URL = "https://github.com/cloudflare/computer";
const DIR = "/t/repo";

export const gitSuite: Suite = {
  name: "git",
  checks: [
    {
      name: "clone shallow https",
      run: async ({ workspace }) => {
        await workspace.git.clone({
          url: REPO_URL,
          dir: DIR,
          depth: 1,
          singleBranch: true,
          noTags: true,
        });
        const entries = await workspace.fs.readdir(DIR);
        const hasReadme = entries.some((e) => e.name === "README.md");
        return hasReadme
          ? pass("git", "clone shallow https", `${entries.length} top-level entries`)
          : fail("git", "clone shallow https", `README.md missing; got ${entries.map((e) => e.name).join(",")}`);
      },
    },
    {
      name: "status clean",
      run: async ({ workspace }) => {
        const st = await workspace.git.status({ dir: DIR });
        return Array.isArray(st) && st.length === 0
          ? pass("git", "status clean", "no pending changes")
          : fail("git", "status clean", `unexpected status: ${JSON.stringify(st).slice(0, 200)}`);
      },
    },
    {
      name: "log has commits",
      run: async ({ workspace }) => {
        const commits = await workspace.git.log({ dir: DIR, depth: 1 });
        return commits.length >= 1
          ? pass("git", "log has commits", `HEAD=${commits[0].oid.slice(0, 8)}`)
          : fail("git", "log has commits", "no commits found");
      },
    },
    {
      name: "diff after edit",
      run: async ({ workspace }) => {
        await workspace.fs.writeFile(`${DIR}/README.md`, "# local edit\n", {});
        const d = await workspace.git.diff({ dir: DIR });
        return d.includes("README.md")
          ? pass("git", "diff after edit", `diff shows ${DIR}/README.md`)
          : fail("git", "diff after edit", `diff unexpected: ${d.slice(0, 200)}`);
      },
    },
  ],
};
```

> 注意：`git clone` 需要 DO 出网（https）。若 DO 网络受限导致 clone 失败，记录为发现项。

- [ ] **Step 2: 注册套件**

```ts
import { gitSuite } from "./suites/git.js";

export const suites: Suite[] = [coreFsSuite, execSuite, toolsSuite, gitSuite];
```

- [ ] **Step 3: 类型检查 + 运行**

Run: `npm run typecheck && ./script/test.sh git`
Expected: 4 项均 `pass`（clone 需网络）。

- [ ] **Step 4: Commit**

```bash
git add -A
git commit -m "feat: git suite (clone/status/log/diff)"
```

---

### Task 7: runtime 套件

**Files:**
- Create: `src/suites/runtime.ts`
- Modify: `src/tester.ts`（注册套件）

**Interfaces:**
- Consumes: `workspace.runtime.exec(source, { encoding, backend })` 与 exec handle 的 `.backend` / `.result()`。
- Produces: `runtimeSuite: Suite`，名 `"runtime"`，检查项 `default backend is shell`、`explicit backend selection`。

- [ ] **Step 1: 创建 `src/suites/runtime.ts`**

```ts
import type { Suite } from "./types.js";
import { fail, pass } from "../report.js";

export const runtimeSuite: Suite = {
  name: "runtime",
  checks: [
    {
      name: "default backend is shell",
      run: async ({ workspace }) => {
        const handle = await workspace.runtime.exec("echo default", { encoding: "utf8" });
        const r = await handle.result();
        return r.exitCode === 0 && r.stdout.trim() === "default"
          ? pass("runtime", "default backend is shell", `resolved backend=${handle.backend}`)
          : fail("runtime", "default backend is shell", `exit=${r.exitCode} out=${r.stdout} backend=${handle.backend}`);
      },
    },
    {
      name: "explicit backend selection",
      run: async ({ workspace }) => {
        const handle = await workspace.runtime.exec("echo explicit", {
          encoding: "utf8",
          backend: "shell",
        });
        const r = await handle.result();
        return r.exitCode === 0 && r.stdout.trim() === "explicit"
          ? pass("runtime", "explicit backend selection", `backend=${handle.backend}`)
          : fail("runtime", "explicit backend selection", `exit=${r.exitCode} out=${r.stdout}`);
      },
    },
  ],
};
```

- [ ] **Step 2: 注册套件**

```ts
import { runtimeSuite } from "./suites/runtime.js";

export const suites: Suite[] = [coreFsSuite, execSuite, toolsSuite, gitSuite, runtimeSuite];
```

- [ ] **Step 3: 类型检查 + 运行**

Run: `npm run typecheck && ./script/test.sh runtime`
Expected: 两项均 `pass`（依赖 exec 套件的 shell 后端可用）。

- [ ] **Step 4: Commit**

```bash
git add -A
git commit -m "feat: runtime suite (backend routing)"
```

---

### Task 8: think 套件（需登录）

**Files:**
- Modify: `wrangler.jsonc`（加 `ai` binding）
- Create: `src/suites/think.ts`
- Modify: `src/tester.ts`（注册套件）

**Interfaces:**
- Consumes: `env.AI`（`Ai` 类型）、`createAITools`、`workspace` 的 Think 兼容面（`useThink: true` 时的 `readFile`/`writeFile` 等）。
- Produces: `thinkSuite: Suite`，名 `"think"`，检查项 `model-ping (GLM)`、`agent wiring surface`。

> 说明：本套件验证"Think agent 需要的两块基石"——模型可用 + workspace 工具面就绪。完整聊天循环属阶段 2，另行验证（Task 11 云端后可用终端手动聊）。

- [ ] **Step 1: 更新 `wrangler.jsonc`**

在 `worker_loaders` 后加：

```jsonc
"ai": { "binding": "AI", "remote": true },
```

- [ ] **Step 2: 创建 `src/suites/think.ts`**

```ts
import type { Suite } from "./types.js";
import { fail, pass, skip } from "../report.js";
import { createAITools } from "@cloudflare/computer/tools";

const MODEL_ID = "@cf/zai-org/glm-5.2";

export const thinkSuite: Suite = {
  name: "think",
  checks: [
    {
      name: "model-ping (GLM)",
      run: async ({ env }) => {
        if (!env.AI) return skip("think", "model-ping (GLM)", "AI binding not configured");
        try {
          const res = await env.AI.run(MODEL_ID, {
            messages: [{ role: "user", content: "Reply with exactly one word: pong" }],
          });
          const text = JSON.stringify(res).toLowerCase();
          return text.includes("pong")
            ? pass("think", "model-ping (GLM)", `model ok: ${JSON.stringify(res).slice(0, 100)}`)
            : fail("think", "model-ping (GLM)", `unexpected: ${JSON.stringify(res).slice(0, 160)}`);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          return fail("think", "model-ping (GLM)", msg);
        }
      },
    },
    {
      name: "agent wiring surface",
      run: async ({ workspace }) => {
        const ws = workspace as unknown as {
          readFile?: unknown;
          writeFile?: unknown;
          readDir?: unknown;
        };
        const hasThinkSurface =
          typeof ws.readFile === "function" &&
          typeof ws.writeFile === "function" &&
          typeof ws.readDir === "function";
        const tools = createAITools({
          workspace,
          shell: {
            defaultBackend: "shell",
            backends: { shell: { description: "just-bash in a Dynamic Worker" } },
          },
        });
        const toolNames = Object.keys(tools).sort().join(",");
        return hasThinkSurface && toolNames.includes("exec")
          ? pass("think", "agent wiring surface", `tools: ${toolNames}`)
          : fail("think", "agent wiring surface", `thinkSurface=${hasThinkSurface}, tools=${toolNames}`);
      },
    },
  ],
};
```

- [ ] **Step 3: 注册套件**

```ts
import { thinkSuite } from "./suites/think.js";

export const suites: Suite[] = [coreFsSuite, execSuite, toolsSuite, gitSuite, runtimeSuite, thinkSuite];
```

- [ ] **Step 4: 类型检查**

Run: `npm run typecheck`
Expected: 无报错。

- [ ] **Step 5: 未登录时本地验证（预期 fail）**

Run: `./script/test.sh think`
Expected: `model-ping` 因未认证返回 `fail`（detail 含 auth 错误）；`agent wiring surface` 应 `pass`。这本身就是一条发现：未登录时 Workers AI 不可用。

- [ ] **Step 6: 登录后复测**

请用户在会话里执行：`! wrangler login`（浏览器 OAuth 完成）。
Run: `./script/test.sh think`
Expected: `model-ping` 转为 `pass`。

- [ ] **Step 7: Commit**

```bash
git add -A
git commit -m "feat: think suite (model ping + agent wiring)"
```

---

### Task 9: container 套件（云端，env 门控）

**Files:**
- Modify: `src/tester.ts`（`withWorkspaceContainer` mixin + env 门控的 container 后端 + `/ws` fetch）
- Modify: `src/env.d.ts`（无需改）
- Create: `src/suites/container.ts`
- Create: `Dockerfile`（云端部署用）
- Modify: `wrangler.jsonc`（加 `containers` 块，Task 11 部署前启用）
- Modify: `src/tester.ts`（注册套件）

**Interfaces:**
- Consumes: `CloudflareContainerBackend` + `withWorkspaceContainer` from `@cloudflare/computer/backends/container`。
- Produces: `containerSuite: Suite`，名 `"container"`，检查项 `node/python/npm present`；本地（无容器）返回 `skip`。

- [ ] **Step 1: 更新 `src/tester.ts`**

```ts
import {
  CloudflareContainerBackend,
  withWorkspaceContainer,
} from "@cloudflare/computer/backends/container";

function buildBackends(self: TesterBase): WorkspaceBackend[] {
  const backends: WorkspaceBackend[] = [];
  if (self.env.LOADER) {
    backends.push(
      new WorkerShellBackend({
        id: "shell",
        loader: self.env.LOADER,
        workspace: workspaceRef(self.ctx),
        ctx: self.ctx,
        commands: [jqModule],
      }),
    );
  }
  if (self.env.ENABLE_CONTAINER === "1") {
    backends.push(
      new CloudflareContainerBackend({
        id: "container",
        container: () => self as unknown as { ws: never },
        workspace: workspaceRef(self.ctx),
      }),
    );
  }
  return backends;
}
```

把类声明改为（`withWorkspaceContainer` 包在 `withWorkspace` 外层）：

```ts
export class Tester extends withWorkspaceContainer(
  withWorkspace(TesterBase, (self) => ({
    storage: self.ctx.storage,
    backends: buildBackends(self),
    useThink: true,
    git: createGitClient(),
  })),
) {
  // 容器 outbound /ws 升级转发（container 后端使用）
  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const anySelf = this as unknown as { container?: { handleFetch(r: Request): Promise<Response> } };
    if (url.pathname === "/ws" && anySelf.container) {
      return anySelf.container.handleFetch(request);
    }
    return super.fetch(request);
  }
}
```

> 注：`container: () => self` 的类型以实际包导出为准；若 `{ ws: never }` 不匹配，按 TS 报错调整，cast 到 container 后端期望的 host 类型。本地 `ENABLE_CONTAINER=0` 时该分支不执行。

- [ ] **Step 2: 创建 `src/suites/container.ts`**

```ts
import type { Suite } from "./types.js";
import { fail, pass, skip } from "../report.js";

async function probe(workspace: { runtime: { exec(c: string, o: { encoding: "utf8"; backend: string }): Promise<{ result(): Promise<{ exitCode: number; stdout: string; stderr: string }> }> } }, cmd: string) {
  const h = await workspace.runtime.exec(cmd, { encoding: "utf8", backend: "container" });
  return await h.result();
}

export const containerSuite: Suite = {
  name: "container",
  checks: [
    {
      name: "node present",
      run: async ({ workspace, runner }) => {
        try {
          const r = await probe(workspace, "node --version");
          return r.exitCode === 0
            ? pass("container", "node present", r.stdout.trim())
            : fail("container", "node present", `exit ${r.exitCode}: ${r.stderr}`);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          return skip("container", "node present", `container backend unavailable (${runner}): ${msg.slice(0, 120)}`);
        }
      },
    },
    {
      name: "python present",
      run: async ({ workspace }) => {
        try {
          const r = await probe(workspace, "python3 --version");
          return r.exitCode === 0
            ? pass("container", "python present", r.stdout.trim())
            : fail("container", "python present", `exit ${r.exitCode}: ${r.stderr}`);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          return skip("container", "python present", `container backend unavailable: ${msg.slice(0, 120)}`);
        }
      },
    },
    {
      name: "npm present",
      run: async ({ workspace }) => {
        try {
          const r = await probe(workspace, "npm --version");
          return r.exitCode === 0
            ? pass("container", "npm present", r.stdout.trim())
            : fail("container", "npm present", `exit ${r.exitCode}: ${r.stderr}`);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          return skip("container", "npm present", `container backend unavailable: ${msg.slice(0, 120)}`);
        }
      },
    },
  ],
};
```

- [ ] **Step 3: 注册套件**

```ts
import { containerSuite } from "./suites/container.js";

export const suites: Suite[] = [
  coreFsSuite, execSuite, toolsSuite, gitSuite, runtimeSuite, thinkSuite, containerSuite,
];
```

- [ ] **Step 4: 创建 `Dockerfile`（云端容器镜像）**

```dockerfile
# 与官方 examples/think 一致：把 computerd 打进带 Node/npm/git 的 Debian 镜像
FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
    curl ca-certificates fuse3 libsqlite3-0 nodejs npm python3 git \
  && rm -rf /var/lib/apt/lists/*
COPY computerd /usr/local/bin/computerd
RUN chmod +x /usr/local/bin/computerd
CMD ["/usr/local/bin/computerd"]
```

> 说明：`computerd` 二进制由 `@cloudflare/computer` 发布制品提供；`wrangler deploy` 会在容器里构建时从镜像上下文取。若镜像构建路径与官方不一致，以 `wrangler deploy` 实际报错为准（这是探索性发现）。Task 11 部署时若失败，回退为只跑非 container 套件。

- [ ] **Step 5: 更新 `wrangler.jsonc`（云端启用容器时打开）**

```jsonc
"containers": [
  {
    "class_name": "Tester",
    "image": "./Dockerfile",
    "instance_type": "standard-2",
    "max_instances": 2,
    "rollout_active_grace_period": 0,
    "rollout_step_percentage": [100]
  }
],
```

并把 `vars` 里的 `ENABLE_CONTAINER` 改为 `"1"`。

> 本地 `wrangler dev` 会因无 Docker 无法构建该块。因此 **本地阶段保持该块注释、`ENABLE_CONTAINER=0`**；Task 11 部署前再打开。

- [ ] **Step 6: 本地类型检查 + 验证（预期 skip）**

Run: `npm run typecheck && ./script/test.sh container`
Expected: 3 项全部 `skip`（container backend 未注册），detail 说明原因。

- [ ] **Step 7: Commit**

```bash
git add -A
git commit -m "feat: container suite (env-gated)"
```

---

### Task 10: test.sh 报告归档 + README + 本地全量测试

**Files:**
- Modify: `script/test.sh`（支持把报告存到 `reports/`）
- Create: `README.md`
- Create: `.gitignore`（追加 `reports/*-local.json`? 不——报告要入库）

**Interfaces:**
- Consumes: 全部 7 个套件。
- Produces: `reports/report-all-local.json`（本地全量报告）；`README.md` 使用说明。

- [ ] **Step 1: 扩展 `script/test.sh`**

把中间的 curl 部分改为：

```bash
mkdir -p reports
echo ">> running suite: $SUITE"
curl -sf "$BASE/test?suite=$SUITE" -o "reports/report-${SUITE//,/_-}.json"
node -e '
  const fs = require("node:fs");
  const r = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
  console.log(`summary: pass=${r.summary.pass} fail=${r.summary.fail} skip=${r.summary.skip}`);
  for (const x of r.results) console.log(`  [${x.status}] ${x.suite}/${x.name}: ${x.detail}`);
' "reports/report-${SUITE//,/_-}.json"
```

- [ ] **Step 2: 创建 `README.md`**

```markdown
# cf-computer capability test

针对 `@cloudflare/computer`（Preview）的能力验证工作台。

## 使用

- `npm install`
- `./script/test.sh all` —— 本地起 `wrangler dev` 并跑全部套件，报告存 `reports/report-all.json`
- `./script/test.sh core-fs` —— 只跑单个套件
- `npm run deploy` —— 部署到 Cloudflare

## 套件

| 套件 | 验证内容 | 本地(未登录) | 云端 |
| --- | --- | --- | --- |
| core-fs | fs 读写/目录/grep | ✅ | ✅ |
| exec | shell 后端 8 条命令 | ✅(若 LOADER 本地可用) | ✅ |
| git | clone/status/log/diff | ✅ | ✅ |
| tools | createAITools 工具集 | ✅ | ✅ |
| runtime | 后端路由 | ✅ | ✅ |
| think | GLM 模型 ping + agent 面 | fail(未认证)/pass(登录) | ✅ |
| container | node/python/npm | skip | ✅(需开启 Containers) |

## 报告

`GET /test?suite=all` 返回 JSON；`GET /report` 返回最近一次。
```

- [ ] **Step 3: 本地全量测试**

Run: `./script/test.sh all`
Expected: 生成 `reports/report-all.json`，打印 summary。**把每个 fail/skip 的原因写进 Task 11 提交的 `FINDINGS.md`**（用表格记录：检查项、本地结果、原因、影响）。

- [ ] **Step 4: Commit**

```bash
git add -A
git commit -m "docs+script: test.sh report archiving, README, local full run"
```

---

### Task 11: 云端部署 + 全量报告 + FINDINGS

**Files:**
- Create: `FINDINGS.md`（能力矩阵 + 发现清单）
- Modify: `wrangler.jsonc`（部署时启用 containers + `ENABLE_CONTAINER=1`）
- Modify: `script/test.sh`（支持指向远端 worker 的 `BASE` 覆盖）

**Interfaces:**
- Consumes: 全部套件、Dockerfile、Cloudflare 账号。
- Produces: `reports/report-all-cloud.json`、`FINDINGS.md`（调查结论 = 目标"完成调查"的交付物）。

- [ ] **Step 1: 让 test.sh 支持远端 worker**

文件头部把：

```bash
BASE="http://127.0.0.1:${PORT}"
```

改为：

```bash
BASE="${WORKER_URL:-http://127.0.0.1:${PORT}}"
```

这样本地 `./script/test.sh all` 仍用本地；云端用 `WORKER_URL=https://<your-worker>.workers.dev ./script/test.sh all`。注意：远端模式跳过"启动 dev"逻辑（已由部署保证）。

- [ ] **Step 2: 启用容器配置并部署**

在 `wrangler.jsonc` 打开 `containers` 块、`ENABLE_CONTAINER=1`。

Run: `npm run deploy`
Expected: 部署成功；返回 worker URL。若容器镜像构建失败，回退：关掉 containers 块与 `ENABLE_CONTAINER`，重新部署，并把失败记录进 FINDINGS。

- [ ] **Step 3: 云端全量测试**

Run: `WORKER_URL=https://<your-worker>.workers.dev ./script/test.sh all`
Expected: `reports/report-all.json`（云端版本）。**注意**：云端跑的是当前报告的 `runner: "cloud"`。

- [ ] **Step 4: 手动验证完整 agent 聊天（可选但推荐）**

浏览器打开 `<worker>/agents/assistant/<name>` 或复用官方 think 示例的 TUI 方式，确认 GLM 模型 + Workspace 工具的完整循环可用。若无需，记录为"阶段 2 待验证"。

- [ ] **Step 5: 写 `FINDINGS.md`**

汇总本地 vs 云端能力矩阵（每套件/每检查项一行：pass/fail/skip + 一句话原因），以及风险与建议。这是"完成调查"的最终交付物。

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "docs: findings and cloud capability matrix"
```

---

## Self-Review 记录

- **Spec 覆盖**：core-fs(Task3)、exec(Task4)、git(Task6)、tools(Task5)、runtime(Task7)、think(Task8)、container(Task9)、HTTP 接口与报告格式(Task2)、错误处理(每检查项 try/catch + skip)、本地→云端流程(Task10/11)、script/test.sh 一条命令出报告(Task2/10) —— 全部覆盖。
- **占位符检查**：无 TBD/TODO；所有代码块为可直接使用的实现。
- **类型一致性**：`runSuite(names, {runner})` 在 tester.ts 与 index.ts 一致；`CheckResult.status` 三态在 report.ts 定义、各处一致；`handle.result()` 返回 `{exitCode, stdout, stderr}` 与 exec-wire 的 `WorkspaceRuntimeResult` 一致（`exitCode` 而非 `code`）；`workspace.git` 的 `status()/log()/diff()` 与 GitClient 接口一致（Task6 代码已核对 GitClient 实际签名）。
- **已知风险**：worker-shell 本地 LOADER 可用性（Task4 验证）、container 镜像构建（Task9/11）、`container: () => self` 类型以实际包导出为准。
