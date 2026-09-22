/**
 * Client authentication instance using Better Auth with Passkey & Admin plugins.
 */
import { createAuthClient } from "better-auth/react";
import { passkeyClient } from "@better-auth/passkey/client";
import { adminClient } from "better-auth/client/plugins";

export const authClient = createAuthClient({
  baseURL: typeof window !== "undefined" ? window.location.origin : undefined,
  fetchOptions: {
    credentials: "include",
  },
  plugins: [passkeyClient(), adminClient()],
});

export const { useSession, signIn, signOut } = authClient;
