const INVALID_BASE_PATH_PATTERN = /:\/\/|[?#\\]|\s/;

export function normalizeBasePath(raw?: string | null): string {
  const trimmed = (raw ?? "").trim();
  if (!trimmed || trimmed === "/") {
    return "";
  }

  if (INVALID_BASE_PATH_PATTERN.test(trimmed)) {
    throw new Error(`Invalid BASE_PATH "${raw}": must be a URL path like "/" or "/up"`);
  }

  const segments = trimmed.split("/").filter(Boolean);
  if (segments.some((segment) => segment === "." || segment === "..")) {
    throw new Error(`Invalid BASE_PATH "${raw}": path traversal segments are not allowed`);
  }

  return segments.length > 0 ? `/${segments.join("/")}` : "";
}

export function toViteBase(basePath?: string | null): string {
  const normalized = normalizeBasePath(basePath);
  return normalized ? `${normalized}/` : "/";
}

export function withBasePath(basePath: string | null | undefined, path: string): string {
  const normalizedBase = normalizeBasePath(basePath);
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  return `${normalizedBase}${normalizedPath}`;
}

export function resolveAllowedHosts(raw?: string | null): string[] | true {
  const trimmed = (raw ?? "").trim();
  if (trimmed === "*" || trimmed.toLowerCase() === "true") {
    return true;
  }

  const hosts = new Set<string>([".ts.net"]);
  if (trimmed) {
    for (const entry of trimmed.split(",")) {
      const host = entry.trim();
      if (host) {
        hosts.add(host);
      }
    }
  }
  return [...hosts];
}

export function isLocalhostName(hostname: string): boolean {
  const normalized = hostname.trim().toLowerCase();
  return normalized === "localhost" || normalized === "127.0.0.1" || normalized === "::1";
}

export function isHostAllowed(hostname: string, allowedHosts: string[] | true): boolean {
  const normalized = hostname.trim().toLowerCase();
  if (!normalized) {
    return false;
  }
  if (allowedHosts === true || isLocalhostName(normalized)) {
    return true;
  }

  return allowedHosts.some((entry) => {
    const pattern = entry.trim().toLowerCase();
    if (!pattern) {
      return false;
    }
    if (pattern.startsWith(".")) {
      return normalized.endsWith(pattern) && normalized.length > pattern.length;
    }
    return normalized === pattern;
  });
}
