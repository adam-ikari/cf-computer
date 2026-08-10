import type { Suite } from "./types.js";
import { fail, pass } from "../report.js";

// git 只支持 https:// URL（0.1.1 plan 约束）。clone 需要 DO 出网。
const REPO_URL = "https://github.com/cloudflare/computer";
const DIR = "/t/repo";

// 0.1.1 的 workspace.git.status() 返回 StatusEntry[]（{path,index,worktree}），
// 只包含非干净路径 —— 干净仓库返回空数组。这里断言每个条目都是"未修改"，
// 空数组视为干净（非 vacuous：若 clone 残留改动或形状不符都会失败）。
function isClean(st: unknown): st is Array<{ index: string; worktree: string }> {
  return (
    Array.isArray(st) &&
    st.every(
      (e) =>
        typeof e === "object" &&
        e !== null &&
        (e as { index?: unknown }).index === " " &&
        (e as { worktree?: unknown }).worktree === " ",
    )
  );
}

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
        return isClean(st)
          ? pass("git", "status clean", "no pending changes")
          : fail("git", "status clean", `unexpected status: ${JSON.stringify(st).slice(0, 200)}`);
      },
    },
    {
      name: "log has commits",
      run: async ({ workspace }) => {
        const commits = await workspace.git.log({ dir: DIR, depth: 1 });
        return commits.length >= 1 && commits[0].oid.length > 0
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
