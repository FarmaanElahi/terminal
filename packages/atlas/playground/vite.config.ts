import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";

const playground = fileURLToPath(new URL(".", import.meta.url));
const packageRoot = fileURLToPath(new URL("..", import.meta.url));

export default defineConfig({
  root: playground,
  server: {
    host: "127.0.0.1",
    port: 5174,
    strictPort: true,
    fs: {
      allow: [packageRoot],
    },
  },
});
