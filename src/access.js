// Roles from the central user-management app (service binding USER_MANAGEMENT → AccessApi).
// This app never stores roles itself: who may do what is decided in user-management.
// Template module: copy it as is to new apps; only PERMISSIONS changes per app.

/** What each action needs. Roles are the default ones from user-management. */
export const PERMISSIONS = {
  read: ["viewer", "editor", "admin"],
  write: ["editor", "admin"],
  delete: ["admin"],
};

export function can(access, action) {
  const allowed = PERMISSIONS[action] ?? [];
  return Boolean(access?.roles?.some((role) => allowed.includes(role)));
}

/**
 * Ask user-management for the signed-in user's roles in this app.
 * Returns { status, roles, displayName?, locale? }, or null if user-management could not be reached
 * (the caller must then fail closed). The email is never logged.
 */
export async function getAccess(env, email) {
  try {
    const result = await env.USER_MANAGEMENT.getAccess(email);
    return {
      status: String(result?.status ?? "none"),
      roles: Array.isArray(result?.roles) ? result.roles.map(String) : [],
      displayName: typeof result?.displayName === "string" ? result.displayName : "",
      locale: typeof result?.locale === "string" ? result.locale : "",
    };
  } catch (err) {
    console.error(JSON.stringify({ event: "access.unavailable", error: String(err?.message ?? err).slice(0, 200) }));
    return null;
  }
}
