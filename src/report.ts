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
