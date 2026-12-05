import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

const sharedTestEnv = {
  NODE_ENV: "test",
  HELIUM_TEST_MODE: "true",
  UP_API_BASE_URL: "http://127.0.0.1:0/blocked",
};

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src/client", import.meta.url)),
    },
  },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: "server",
          environment: "node",
          include: ["src/server/**/*.test.ts", "src/shared/**/*.test.ts"],
          setupFiles: ["./src/test/setup.ts"],
          env: sharedTestEnv,
        },
      },
      {
        extends: true,
        test: {
          name: "client",
          environment: "happy-dom",
          include: ["src/client/**/*.test.{ts,tsx}"],
          setupFiles: ["./src/test/setup.ts"],
          env: sharedTestEnv,
        },
      },
    ],
  },
});
