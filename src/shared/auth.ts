export interface PasskeySummary {
  id: string;
  name: string;
  deviceType: string;
  backedUp: boolean;
  createdAt: string;
  lastUsedAt: string | null;
}

export interface AuthStatus {
  authenticated: boolean;
  upConfigured: boolean;
  recoveryCodesRemaining: number;
  needsPasskeySetup: boolean;
}
