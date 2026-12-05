export type UpApiMode = "mock" | "live";

export interface HealthResponse {
  status: "ok";
  upApiMode: UpApiMode;
  tokenConfigured: boolean;
}
