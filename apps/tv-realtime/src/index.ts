import { handleHttp } from "./http";
import { loadConfig, type WorkerEnv } from "./protocol";

export { TradingViewProxyDO } from "./do";

export default {
  async fetch(req: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(req.url);
    const cfg = loadConfig(env);

    // WebSocket upgrade → straight to the single global DO instance.
    if (req.headers.get("Upgrade")?.toLowerCase() === "websocket") {
      if (url.pathname !== "/ws") {
        return new Response("WebSocket upgrades must use /ws", { status: 404 });
      }
      const id = env.TV_PROXY.idFromName("global");
      const stub = env.TV_PROXY.get(id);
      return stub.fetch(req);
    }

    return handleHttp(req, env, cfg);
  },
} satisfies ExportedHandler<WorkerEnv>;
