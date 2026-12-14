export type Flash = { ok?: string; err?: string };

export function flashUrl(path: string, params: Flash): string {
  const search = new URLSearchParams();
  if (params.ok) search.set("ok", params.ok);
  if (params.err) search.set("err", params.err);
  const query = search.toString();
  return query ? `${path}?${query}` : path;
}

export function errorCode(error: unknown): string {
  if (error instanceof Error) {
    const message = error.message;
    if (/^[A-Z_]+(:.*)?$/.test(message)) return message;
    if (/^(NOT_FOUND|ALREADY|UNITS_INVALID|TITLE_REQUIRED|ADVANCE_INVALID|PAYOUT_FAILED)$/.test(message)) return message;
    return "UNEXPECTED";
  }
  return "UNEXPECTED";
}

export function readFlash(searchParams: { ok?: string; err?: string }): Flash {
  const flash: Flash = {};
  if (typeof searchParams.ok === "string") flash.ok = searchParams.ok;
  if (typeof searchParams.err === "string") flash.err = searchParams.err;
  return flash;
}
