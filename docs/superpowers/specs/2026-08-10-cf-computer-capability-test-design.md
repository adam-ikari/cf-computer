# Cloudflare Computer 能力验证工作台 — 设计文档

日期：2026-08-10

## 背景与目标

用户想基于 Cloudflare Computer（`@cloudflare/computer`，Preview 阶段）构建自己的云端 agent（暂称"云端 claw"）。由于该库 2026-08-03 刚发布且 API 不稳定，先做一个**能力验证工作台**：通过一套可重复的自动化检查项，验证库的核心能力在本地与云端分别是否可用、有哪些坑，为后续产品形态决策提供依据。

阶段 2（产品形态）不在本文档范围。本阶段只产出测试工作台 + 测试报告。

## 关键约束

- 库为 **PREVIEW ONLY**，API 可能变更。
- 本机**无 Docker**：container 后端本地不可跑，只能在云端验证。
- 模型用 GLM `@cf/zai-org/glm-5.2`（Workers AI），需要账号开通 Workers AI + Worker Loaders。
- wrangler 需 `nodejs_compat`（shell 后端还需 `experimental` + Worker Loader binding）。
- git 只支持 `https://` URL。
- 每个检查项独立 `try/catch`，单项失败不中断整轮。

## 架构

```
浏览器/curl ──GET /test?suite=<名称>──▶ Worker ──▶ Tester Durable Object
                                        │            ├── Workspace (SQLite VFS)
                                        │            ├── shell 后端 (just-bash, env.LOADER)
                                        │            └── container 后端 (可选, 云端)
                                        └── GET /report ── 最近一次测试报告(JSON)
```

- 一个 Durable Object `Tester`：持有 Workspace + 后端，接线方式参考官方 `examples/think`。
- 一个 Worker 入口：`/test` 路由分发到检查套件，`/report` 返回最近一次报告。
- 一个 Workspace 实例对应一个固定 DO 名称（如 `tester`），保证测试在工作空间上可重复执行；每轮测试可用独立子目录隔离。

## 检查套件

| 套件 | 检查项 | 依赖 | 本地可跑 |
|---|---|---|---|
| `core-fs` | writeFile / readFile / mkdir / readdir / rm / grep | 无 | ✅ |
| `exec` | echo / ls / grep / sed·awk / jq / sort / find（just-bash 内置命令集） | Worker Loaders | ✅ |
| `git` | workspace.git clone(https) → status / log / diff | 公网 https | ✅ |
| `tools` | createAITools 生成 read/write/edit/ls/exec，工具 schema 合法 | 无 | ✅ |
| `runtime` | 默认后端路由 + 显式 `{backend:"shell"}` | 同 exec | ✅ |
| `think` | Think agent 收到消息 → 流式回复 → 真实调用工具 | Workers AI + 登录 | ⚠️ 需登录 |
| `container` | full Linux：npm / node / python 实跑 | Docker(本地) / Containers(云端) | ❌ 本机无 Docker |

### 各套件检查项明细

- **core-fs**：`workspace.fs` 的 `writeFile` / `readFile`（含 utf8 与二进制 byte 回读）/ `mkdir`（含嵌套）/ `readdir` / `rm` / `grep`。每项断言返回内容与期望一致。
- **exec**：通过 `workspace.runtime.exec` 在 shell 后端跑 `echo`、`ls`、`grep`、`sed`/`awk`、`jq`、`sort`、`find`，断言 `stdout` 与 `exitCode`。
- **git**：`workspace.git.clone({ url, dir })` 克隆一个公开仓库（如 github.com/cloudflare/computer 的浅克隆），然后 `status` / `log` / `diff`，断言目录内有文件、status 干净。
- **tools**：调用 `createAITools` 生成工具集，断言包含 read/write/edit/ls/exec，且每个工具具备 AI SDK v7 `tool` 的 `description` 与 `parameters` schema。
- **runtime**：无 `backend` 时默认路由到 `shell`；显式 `{ backend: "shell" }` 也走 shell；断言结果一致。
- **think**：构造 `Think` agent（GLM 模型），发一条会触发工具调用的消息（如"在 workspace 里写一个 hello.txt"），断言回复流完成且工具实际执行、文件落盘。需要 AI 可用。
- **container**：`{ backend: "container" }` 下跑 `node --version` / `python3 --version` / `npm --version`，断言真实二进制可用。需要 container 后端可用。

## HTTP 接口

```
GET /test/all                  → 跑全部可用套件
GET /test?suite=core-fs        → 跑单个套件
GET /test?suite=exec,git       → 跑多个套件（逗号分隔）
GET /report                    → 最近一次测试结果
GET /                          → 使用说明（纯文本）
```

## 报告格式

```json
{
  "ts": "2026-08-10T09:00:00.000Z",
  "runner": "local" ,
  "results": [
    { "suite": "core-fs", "name": "write+read", "status": "pass", "detail": "writeFile+readFile roundtrip ok, 12 bytes" },
    { "suite": "exec",    "name": "jq",         "status": "fail", "detail": "jq: command not found" },
    { "suite": "think",   "name": "chat",       "status": "skip", "detail": "AI binding unavailable" }
  ],
  "summary": { "pass": 5, "fail": 1, "skip": 1 }
}
```

`status` 取值：`pass` / `fail` / `skip`。`skip` 用于依赖不可用时的检查项（如未登录时 think 套件）。

## 项目结构

```
cf-computer/
├── package.json
├── tsconfig.json
├── wrangler.jsonc          # DO + nodejs_compat + experimental + worker_loaders + ai binding
├── src/
│   ├── index.ts            # 入口 + /test /report 路由
│   ├── tester.ts           # DO + Workspace + 后端接线
│   ├── report.ts           # 报告类型与生成
│   └── suites/             # 每个套件一个文件，导出检查项数组
│       ├── core-fs.ts
│       ├── exec.ts
│       ├── git.ts
│       ├── tools.ts
│       ├── runtime.ts
│       ├── think.ts        # 可选：需 AI
│       └── container.ts    # 可选：需 container
└── script/
    └── test.sh             # 一键：wrangler dev + curl 套件端点
```

每个 suite 文件导出 `CheckItem[]`，`CheckItem = { name: string; run(ctx): Promise<CheckResult> }`。`ctx` 提供 `workspace`、`env`、`getRunnerMode()` 等。

## 测试流程

1. `git init` + `npm install` + `npm run dev`（`wrangler dev`），本地无 AI 先测 5 个套件。
2. `curl localhost:8787/test/all`，记录本地报告（exec/git/tools/runtime/core-fs）。
3. 用户执行 `! wrangler login` 登录；确认 Workers AI 可用后，启用 think 套件。
4. `wrangler deploy` 部署到云端，云端重跑全部，含 container 套件（若账号开通 Containers）。
5. 汇总两份报告（本地 vs 云端），输出能力矩阵，作为阶段 2 决策依据。

## 错误处理

- 每个检查项内部 `try/catch`，捕获异常转为 `fail` + 错误信息，不中断整轮。
- 依赖缺失（AI 绑定未配置、container 未启用）时对应检查项返回 `skip`，并在 `detail` 说明原因。
- `/test` 对未知 suite 名返回 400 与可用套件列表。

## 验收标准

1. 本地 `wrangler dev` 下 5 个本地套件全部有明确 pass/fail 结果，报告 JSON 格式正确。
2. 登录后 think 套件可用（若 Workers AI 正常）。
3. 云端部署后 container 套件有结果（开通 Containers 则 pass，否则 skip）。
4. `script/test.sh` 一条命令能重复跑出报告。
