import { handleHttp } from "./http";
import { loadConfig, type WorkerEnv } from "./protocol";

export default {
  async fetch(req: Request, env: WorkerEnv): Promise<Response> {
    const cfg = loadConfig(env);
    return handleHttp(req, env, cfg);
  },
} satisfies ExportedHandler<WorkerEnv>;
