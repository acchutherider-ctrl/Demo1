import "server-only";

type SupabaseCredentials = {
  url: string;
  anonKey: string;
  serviceKey: string;
};

function configuredValue(name: string): string {
  const value = process.env[name];
  if (!value || value.startsWith("replace-") || value.includes("YOUR_PROJECT_ID")) {
    throw new Error(`Missing or placeholder environment value: ${name}`);
  }
  return value;
}

export function getSupabaseCredentials(): SupabaseCredentials {
  return {
    url: configuredValue("NEXT_PUBLIC_SUPABASE_URL").replace(/\/+$/, ""),
    anonKey: configuredValue("NEXT_PUBLIC_SUPABASE_ANON_KEY"),
    serviceKey: configuredValue("SUPABASE_SERVICE_ROLE_KEY"),
  };
}

export function isSupabaseConfigured(): boolean {
  try {
    getSupabaseCredentials();
    return true;
  } catch {
    return false;
  }
}

export async function supabaseRequest<T>(
  path: string,
  options: {
    method?: string;
    body?: BodyInit | null;
    bearer?: string;
    serviceRole?: boolean;
    headers?: Record<string, string>;
    cache?: RequestCache;
  } = {},
): Promise<T> {
  const credentials = getSupabaseCredentials();
  const key = options.serviceRole ? credentials.serviceKey : credentials.anonKey;
  const response = await fetch(`${credentials.url}${path}`, {
    method: options.method ?? "GET",
    body: options.body,
    cache: options.cache ?? "no-store",
    headers: {
      apikey: key,
      Authorization: `Bearer ${options.bearer ?? key}`,
      ...(options.body && !(options.body instanceof FormData)
        ? { "Content-Type": "application/json" }
        : {}),
      ...options.headers,
    },
  });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Supabase request failed (${response.status}): ${body.slice(0, 500)}`);
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export function supabaseStoragePath(bucket: string, objectPath: string): string {
  return `/storage/v1/object/${encodeURIComponent(bucket)}/${objectPath
    .split("/")
    .map(encodeURIComponent)
    .join("/")}`;
}
