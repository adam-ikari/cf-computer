import { suites, Tester } from "./tester.js";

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
      const names = suiteParam === "all" ? [] : suiteParam.split(",").map((s) => s.trim()).filter(Boolean);
      const known = suites.map((s) => s.name);
      const unknown = names.filter((n) => !known.includes(n));
      if (unknown.length > 0) {
        return Response.json(
          { error: `unknown suite${unknown.length > 1 ? "s" : ""}: ${unknown.join(", ")}`, suites: known },
          { status: 400 },
        );
      }
      const report = await stub.runSuite(names, { runner: isLocalHost(request.url) ? "local" : "cloud" });
      return Response.json(report);
    }

    if (url.pathname === "/report") {
      return Response.json(await stub.getReport());
    }

    return new Response("not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
