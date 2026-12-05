export type AuthMode = "live" | "mock";

export interface AuthStatus {
  configured: boolean;
  mode: AuthMode | null;
  remember: boolean;
}
