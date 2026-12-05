import type { IncomingHttpHeaders } from "node:http";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import {
  normalizeBasePath,
  resolveAllowedHosts,
  toViteBase,
  withBasePath,
} from "./src/shared/basePath.ts";

const apiPort = process.env.PORT ?? "3001";
const basePath = normalizeBasePath(process.env.BASE_PATH);
const viteBase = toViteBase(basePath);
const apiProxyPath = withBasePath(basePath, "/api");
const allowedHosts = resolveAllowedHosts(process.env.ALLOWED_HOSTS);

function isProxiedRequest(headers: IncomingHttpHeaders): boolean {
  return Boolean(
    headers["x-forwarded-proto"] ||
      headers["x-forwarded-host"] ||
      headers["x-forwarded-for"] ||
      headers.forwarded,
  );
}

function hasBasePathPrefix(url: string, prefix: string): boolean {
  return url === prefix || url.startsWith(`${prefix}/`) || url.startsWith(`${prefix}?`);
}

function restoreStrippedBasePath(url: string, prefix: string): string {
  if (!url || url === "/") {
    return `${prefix}/`;
  }
  return `${prefix}${url.startsWith("/") ? url : `/${url}`}`;
}

function subpathProxyPlugin(prefix: string): Plugin {
  return {
    name: "helium-subpath-proxy",
    configureServer(server) {
      if (!prefix) {
        return;
      }

      // Support reverse proxies (e.g. `tailscale serve --set-path /up http://127.0.0.1:5173`)
      // that strip the mount prefix before forwarding, while preserving direct local redirects.
      server.middlewares.use((req, _res, next) => {
        if (req.url && isProxiedRequest(req.headers) && !hasBasePathPrefix(req.url, prefix)) {
          req.url = restoreStrippedBasePath(req.url, prefix);
        }
        next();
      });

      server.httpServer?.prependListener("upgrade", (req) => {
        if (req.url && isProxiedRequest(req.headers) && !hasBasePathPrefix(req.url, prefix)) {
          req.url = restoreStrippedBasePath(req.url, prefix);
        }
      });
    },
  };
}

const proxyConfig = {
  [apiProxyPath]: {
    target: `http://127.0.0.1:${apiPort}`,
    changeOrigin: false,
  },
};

export default defineConfig({
  base: viteBase,
  plugins: [react(), tailwindcss(), subpathProxyPlugin(basePath)],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src/client", import.meta.url)),
    },
  },
  server: {
    host: "0.0.0.0",
    port: Number(process.env.CLIENT_PORT ?? 5173),
    allowedHosts,
    proxy: proxyConfig,
  },
  preview: {
    host: "0.0.0.0",
    port: Number(process.env.CLIENT_PORT ?? 5173),
    allowedHosts,
    proxy: proxyConfig,
  },
});
