import { serve } from "@hono/node-server";
import { withBasePath } from "../shared/basePath.ts";
import { createApp } from "./app.ts";
import { loadConfig } from "./config.ts";

const config = loadConfig();
const app = createApp(config);
const apiBasePath = withBasePath(config.basePath, "/api");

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
