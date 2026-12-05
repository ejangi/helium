import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src/client", import.meta.url)),
    },
  },
  test: {
    environment: "happy-dom",
    setupFiles: ["./src/test/setup.ts"],
    env: {
      NODE_ENV: "test",
      HELIUM_TEST_MODE: "true",
      UP_API_MODE: "mock",
      UP_API_TOKEN: "test-token-not-real",
      UP_API_BASE_URL: "http://127.0.0.1:0/blocked",
    },
  },
});
