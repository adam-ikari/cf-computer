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
