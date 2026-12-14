import { createAuthClient } from "better-auth/react";

/** Browser-side Better Auth client: sign in, sign up and sign out against `/api/auth`. */
export const authClient = createAuthClient();
