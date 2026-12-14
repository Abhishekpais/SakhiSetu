import { NextResponse, type NextRequest } from "next/server";

export function middleware(request: NextRequest) {
  const headers = new Headers(request.headers);
  headers.set("x-pathname", request.nextUrl.pathname);

  const response = NextResponse.next({ request: { headers } });
  // Prevent browser back-button cache on full document loads after sign out,
  // while letting Next.js RSC client router respect staleTimes for fast tab switching.
  if (!request.headers.get("rsc")) {
    response.headers.set("Cache-Control", "no-store, no-cache, must-revalidate, private");
    response.headers.set("Pragma", "no-cache");
    response.headers.set("Expires", "0");
  }
  return response;
}

export const config = {
  matcher: ["/member/:path*", "/leader/:path*", "/buyer/:path*", "/ops/:path*"],
};
