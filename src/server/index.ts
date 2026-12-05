import { readFileSync } from "node:fs";
import { createServer as createHttpsServer } from "node:https";
import tls from "node:tls";
import { serve } from "@hono/node-server";
import { withBasePath } from "../shared/basePath.ts";
import { createApp } from "./app.ts";
import { isTestRuntime, loadConfig } from "./config.ts";

if (!isTestRuntime()) {
  tls.DEFAULT_MIN_VERSION = "TLSv1.3";
}

const config = loadConfig();
const app = createApp(config);
const apiBasePath = withBasePath(config.basePath, "/api");

if (config.tlsCertPath && config.tlsKeyPath) {
  const cert = readFileSync(config.tlsCertPath);
  const key = readFileSync(config.tlsKeyPath);

  serve(
    {
      fetch: app.fetch,
      port: config.port,
      hostname: "0.0.0.0",
      createServer: createHttpsServer,
      serverOptions: {
        cert,
        key,
        minVersion: "TLSv1.3",
        maxVersion: "TLSv1.3",
      },
    },
    (info) => {
      console.log(
        `Helium API listening on https://${info.address}:${info.port}${apiBasePath} (TLS 1.3)`,
      );
    },
  );
} else {
  serve(
    {
      fetch: app.fetch,
      port: config.port,
      hostname: "0.0.0.0",
    },
    (info) => {
      console.log(`Helium API listening on http://${info.address}:${info.port}${apiBasePath}`);
    },
  );
}
