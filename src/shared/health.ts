import type { AuthMode } from "./auth.ts";

export type UpApiMode = AuthMode | "unconfigured";

export interface HealthResponse {
  status: "ok";
  upApiMode: UpApiMode;
  tokenConfigured: boolean;
}
