import type { Suite } from "./types.js";
import type { WorkspaceClient } from "@cloudflare/computer";
import { fail, pass } from "../report.js";

async function run(workspace: WorkspaceClient, command: string) {
  const handle = await workspace.runtime.exec(command, { encoding: "utf8", backend: "shell" });
  return await handle.result();
}

// `/t` is rm'd by cleanScratch before each suite; workspace fs.writeFile does
// NOT create parent dirs, so mkdir it first in checks that seed files.
async function seed(workspace: WorkspaceClient, path: string, content: string) {
  await workspace.fs.mkdir("/t", { recursive: true });
  await workspace.fs.writeFile(path, content);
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
        await seed(workspace, "/t/ls-probe.txt", "x");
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
        await seed(workspace, "/t/g.txt", "one\ntwo\n");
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
        await seed(workspace, "/t/find-probe.txt", "x");
        const r = await run(workspace, "find /t -name find-probe.txt");
        if (r.exitCode !== 0) return fail("exec", "find", `exit ${r.exitCode}: ${r.stderr}`);
        return r.stdout.includes("find-probe.txt")
          ? pass("exec", "find", r.stdout.trim())
          : fail("exec", "find", `not found: ${r.stdout}`);
      },
    },
  ],
};
