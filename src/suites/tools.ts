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
        // 0.1.1 emits AI SDK v7 tools: the input schema lives on `inputSchema`
        // (a zod Schema with .toJSONSchema()), not on `parameters` as older
        // SDK versions/docs had it.
        const tools = createAITools({ workspace }) as Record<string, unknown>;
        const read = tools.read as
          | {
              description?: unknown;
              inputSchema?: {
                toJSONSchema?: () => { type?: unknown; properties?: Record<string, unknown> };
              };
            }
          | undefined;
        const schema = read?.inputSchema?.toJSONSchema?.();
        const ok =
          !!read &&
          typeof read.description === "string" &&
          !!read.inputSchema &&
          !!schema &&
          schema.type === "object" &&
          typeof schema.properties === "object" &&
          !!schema.properties &&
          "path" in schema.properties;
        return ok
          ? pass(
              "tools",
              "tool schema shape",
              `read.description + inputSchema.toJSONSchema() {properties: ${Object.keys(schema!.properties!).join(",")}}`,
            )
          : fail(
              "tools",
              "tool schema shape",
              `malformed tool: ${JSON.stringify({
                readKeys: read ? Object.keys(read) : null,
                schemaType: schema?.type,
                props: schema?.properties ? Object.keys(schema.properties) : null,
              })}`,
            );
      },
    },
  ],
};
