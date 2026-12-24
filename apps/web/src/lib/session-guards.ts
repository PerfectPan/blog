import type { SessionUser } from "@blog/shared";
import { redirect } from "@tanstack/react-router";
import { getRequest } from "@tanstack/react-start/server";
import { getSessionUserFromRequest } from "./session-core.js";

/** Throws toward /login if there is no session; returns the session user. */
export async function requireSession(): Promise<SessionUser> {
  const sessionUser = await getSessionUserFromRequest(getRequest());
  if (!sessionUser) {
    // Not logged in -> send to the login page.
    throw redirect({ to: "/login" });
  }
  return sessionUser;
}

/** Throws toward /login (no session) or / (not admin); returns the session user. */
export async function requireAdmin(): Promise<SessionUser> {
  const sessionUser = await requireSession();
  if (sessionUser.role !== "admin") {
    // Logged in but not an admin -> bounce home (no admin content leaks).
    throw redirect({ to: "/" });
  }
  return sessionUser;
}
