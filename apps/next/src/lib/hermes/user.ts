export const HERMES_USER_HEADER = "x-hermes-user";

type UserSource = {
  request: Request;
  body?: unknown;
};

export function resolveHermesUserId({ request, body }: UserSource): string {
  const bodyUserId =
    body && typeof body === "object" && "userId" in body
      ? String((body as { userId?: unknown }).userId ?? "")
      : "";
  const headerUserId = request.headers.get(HERMES_USER_HEADER) ?? "";
  const queryUserId = new URL(request.url).searchParams.get("userId") ?? "";
  const userId = bodyUserId || headerUserId || queryUserId || "anonymous";

  return userId.trim().slice(0, 128) || "anonymous";
}
