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
