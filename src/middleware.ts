import { NextResponse, type NextRequest, type NextFetchEvent } from "next/server";

/**
 * Middleware.
 *
 * With Clerk configured, requests flow through clerkMiddleware and route
 * protection uses Clerk session claims. Without Clerk (local dev / tests) the
 * console relies on the dev-identity cookie checked in layouts/pages, so this
 * middleware simply passes requests through.
 */
export async function middleware(request: NextRequest, event: NextFetchEvent) {
  const configured =
    process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY && process.env.CLERK_SECRET_KEY;

  if (configured) {
    const { clerkMiddleware, createRouteMatcher } = await import("@clerk/nextjs/server");
    const isProtected = createRouteMatcher([
      "/",
      "/sentences(.*)",
      "/gates(.*)",
      "/queue(.*)",
      "/memory(.*)",
      "/capacity(.*)",
      "/handover(.*)",
      "/audit(.*)",
      "/reserved(.*)",
      "/settings(.*)",
    ]);
    return clerkMiddleware(async (auth, req) => {
      if (isProtected(req)) {
        await auth.protect();
      }
      return NextResponse.next();
    })(request, event);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
};
