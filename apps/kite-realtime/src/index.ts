import { handleHttp } from "./http";
import { loadConfig, type WorkerEnv } from "./protocol";

export { KitePostbackDO } from "./postback-do";

export default {
  async fetch(req: Request, env: WorkerEnv): Promise<Response> {
    const cfg = loadConfig(env);
    const url = new URL(req.url);

    // WS upgrade for the per-account order-update fan-out goes straight
    // to the single global DO instance, which authenticates via Kite's
    // /user/profile and then routes incoming postbacks to the matching
    // user_id.
    if (
      req.headers.get("Upgrade")?.toLowerCase() === "websocket" &&
      url.pathname === "/ws/orders"
    ) {
      if (env.KITE_POSTBACK === undefined) {
        return new Response("KITE_POSTBACK DO not bound", { status: 500 });
      }
      const stub = env.KITE_POSTBACK.get(env.KITE_POSTBACK.idFromName("global"));
      return stub.fetch(req);
    }

    return handleHttp(req, env, cfg);
  },
} satisfies ExportedHandler<WorkerEnv>;
