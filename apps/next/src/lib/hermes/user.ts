export const HERMES_USER_HEADER = "x-hermes-user";
export const HERMES_SESSION_HEADER = "x-hermes-session";

type UserSource = {
  request: Request;
  body?: unknown;
};

export function resolveHermesUserId({ request, body }: UserSource): string {
  return resolveRequestIdentifier({
    request,
    body,
    bodyKey: "userId",
    nestedBodyKey: "userId",
    headerName: HERMES_USER_HEADER,
    queryKey: "userId",
    fallback: "anonymous",
  });
}

export function resolveHermesSessionId({ request, body }: UserSource): string {
  return resolveRequestIdentifier({
    request,
    body,
    bodyKey: "sessionId",
    nestedBodyKey: "sessionId",
    headerName: HERMES_SESSION_HEADER,
    queryKey: "sessionId",
    fallback: "",
  });
}

function resolveRequestIdentifier({
  request,
  body,
  bodyKey,
  nestedBodyKey,
  headerName,
  queryKey,
  fallback,
}: UserSource & {
  bodyKey: string;
  nestedBodyKey: string;
  headerName: string;
  queryKey: string;
  fallback: string;
}): string {
  const bodyValue = readBodyString(body, bodyKey);
  const nestedBodyValue = readNestedBodyString(body, nestedBodyKey);
  const headerValue = request.headers.get(headerName) ?? "";
  const queryValue = new URL(request.url).searchParams.get(queryKey) ?? "";
  const value = bodyValue || nestedBodyValue || headerValue || queryValue || fallback;

  return value.trim().slice(0, 128);
}

function readBodyString(body: unknown, key: string): string {
  if (!body || typeof body !== "object" || !(key in body)) {
    return "";
  }
  return String((body as Record<string, unknown>)[key] ?? "");
}

function readNestedBodyString(body: unknown, key: string): string {
  if (
    !body
    || typeof body !== "object"
    || !("properties" in body)
    || !(body as { properties?: unknown }).properties
    || typeof (body as { properties?: unknown }).properties !== "object"
  ) {
    return "";
  }
  const properties = (body as { properties: Record<string, unknown> }).properties;
  return key in properties ? String(properties[key] ?? "") : "";
}
