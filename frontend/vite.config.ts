import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      "/api/v1": "http://localhost:3000",
      "^/v/": "http://localhost:3000",
      "^/s/": {
        target: "http://localhost:3000",
        // React shows the pages it has. The rest still come from Express.
        bypass: (req) =>
          /^\/s\/[^/]+\/?$/.test(req.url ?? "") ? "/index.html" : undefined,
      },
      "/api": {
        target: "http://localhost:3000",
        rewrite: (path) => path.replace(/^\/api/, ""),
      },
    },
  },
});
