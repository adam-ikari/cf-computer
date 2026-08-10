// Transitional stub so the durable_objects binding in wrangler.jsonc resolves.
// Replaced by the real Tester implementation in Task 2.
export class Tester {
  async fetch(request: Request): Promise<Response> {
    return new Response("Tester stub", { status: 501 });
  }
}

export default {
  async fetch(request: Request): Promise<Response> {
    return new Response("Cloudflare Computer capability test worker\n", {
      headers: { "content-type": "text/plain" },
    });
  },
} satisfies ExportedHandler<Env>;
