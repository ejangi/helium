export type UpApiMode = "live" | "unconfigured";

export interface HealthResponse {
  status: "ok";
  authenticated: boolean;
  upApiMode: UpApiMode;
  tokenConfigured: boolean;
}
