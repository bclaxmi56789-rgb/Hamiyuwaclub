import { createMiddleware } from "@tanstack/react-start";

/**
 * Attaches the server-signed role unlock token (Admin or Employee) to serverFn calls
 * so backend handlers can enforce role checks beyond client-side UI locks.
 */
export const attachRoleToken = createMiddleware({ type: "function" }).client(
  async ({ next }) => {
    let roleToken = "";
    if (typeof window !== "undefined") {
      try {
        const saved = JSON.parse(sessionStorage.getItem("hami_pin_lock_v1") || "null");
        if (saved && typeof saved.roleToken === "string") {
          roleToken = saved.roleToken;
        }
      } catch {
        // ignore storage errors
      }
    }
    return next({
      headers: roleToken ? { "x-hami-role-token": roleToken } : {},
    });
  },
);
