import { withBasePath } from "../../shared/basePath.ts";

export function apiPath(path: string, baseUrl: string = import.meta.env.BASE_URL): string {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  const prefixed =
    normalized.startsWith("/api/") || normalized === "/api" ? normalized : `/api${normalized}`;
  return withBasePath(baseUrl, prefixed);
}
