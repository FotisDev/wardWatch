/** A message fit to show a user, from a Zod validation error, a Postgres error or anything else. */
export function errorMessage(e: unknown): string {
  if (e && typeof e === "object") {
    if ("issues" in e && Array.isArray(e.issues)) {
      return e.issues.map((i: { message?: string }) => i.message).filter(Boolean).join(". ");
    }
    if ("message" in e && typeof e.message === "string") return e.message;
  }
  return String(e);
}
