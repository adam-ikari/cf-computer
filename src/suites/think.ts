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
        // 0.1.1: with `useThink: true` in the withWorkspace options, getWorkspace's
        // makeClient() does `Object.assign(client, createThinkCompatibility(client.fs))`,
        // so the returned client exposes top-level readFile/writeFile/readDir/etc.
        // (dist/index.js ~line 5320). Verified against the real package.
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
