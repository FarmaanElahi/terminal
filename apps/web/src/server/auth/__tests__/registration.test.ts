import { describe, expect, it, vi } from "vitest";
import {
  PasskeyRegistrationService,
  RegistrationDeniedError,
  type PasskeyRegistrationOptions,
} from "../registration.js";

interface MockDbOptions {
  /** Rows returned by the `passkey` lookup. */
  passkeys?: Array<{ id: string }>;
  /** Rows returned by the `user` lookup. */
  users?: Array<Record<string, unknown>>;
  /** Value of the `allowPublicRegistration` system setting. */
  publicRegistration?: boolean;
  /** Row returned by the invitation lookup, if any. */
  invitation?: Record<string, unknown> | null;
}

const EXISTING_USER = {
  id: "u_2",
  email: "existing@terminal.com",
  name: "Existing User",
  role: "user",
  emailVerified: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};

/**
 * Builds a D1 double for PasskeyRegistrationService. Lookups are resolved in
 * call order: passkeys, users, then the public-registration setting, then the
 * invitation.
 */
function createMockDb(opts: MockDbOptions = {}) {
  const insertValues = vi.fn().mockResolvedValue(undefined);
  const updateWhere = vi.fn().mockResolvedValue(undefined);

  const all = vi
    .fn()
    .mockResolvedValueOnce(opts.passkeys ?? [])
    .mockResolvedValueOnce(opts.users ?? []);

  const get = vi
    .fn()
    .mockResolvedValueOnce(
      opts.publicRegistration ? { key: "allowPublicRegistration", value: "true" } : null,
    )
    .mockResolvedValue(opts.invitation ?? null);

  const db = {
    select: vi.fn().mockReturnValue({
      from: vi.fn().mockReturnValue({
        all,
        where: vi.fn().mockReturnValue({ get }),
      }),
    }),
    insert: vi.fn().mockReturnValue({ values: insertValues }),
    update: vi.fn().mockReturnValue({
      set: vi.fn().mockReturnValue({ where: updateWhere }),
    }),
  } as any;

  return { db, insertValues, updateWhere, all, get };
}

function serviceFor(opts: MockDbOptions & PasskeyRegistrationOptions = {}) {
  const { allowRecovery, ...dbOpts } = opts;
  const mocks = createMockDb(dbOpts);
  const service = new PasskeyRegistrationService(mocks.db, { allowRecovery });
  return { service, ...mocks };
}

const VALID_INVITATION = {
  id: "inv_1",
  token: "valid_token",
  email: null,
  role: "admin",
  expiresAt: new Date(Date.now() + 86_400_000), // tomorrow
  usedAt: null,
};

describe("PasskeyRegistrationService", () => {
  it("throws an error when email is missing", async () => {
    const mockDb = {
      select: vi.fn(),
    } as any;

    const service = new PasskeyRegistrationService(mockDb);
    await expect(service.resolveUser({ context: JSON.stringify({}) })).rejects.toThrow(
      "Email is required for passkey registration",
    );
  });

  it("creates master admin on a cold start with no users and no passkeys", async () => {
    const { service, insertValues } = serviceFor({});

    const user = await service.resolveUser({
      context: JSON.stringify({ email: "admin@terminal.com", name: "Master Admin" }),
    });

    expect(user.role).toBe("admin");
    expect(user.email).toBe("admin@terminal.com");
    expect(user.name).toBe("Master Admin");
    expect(insertValues).toHaveBeenCalled();
  });

  describe("existing accounts", () => {
    it("refuses to attach a passkey to an existing account without an invitation", async () => {
      // Knowing an email address must not be enough to bind a new authenticator
      // to the account that owns it.
      const { service, insertValues, updateWhere } = serviceFor({
        passkeys: [{ id: "p1" }],
        users: [EXISTING_USER],
      });

      await expect(
        service.resolveUser({
          context: JSON.stringify({ email: "existing@terminal.com" }),
        }),
      ).rejects.toBeInstanceOf(RegistrationDeniedError);

      expect(insertValues).not.toHaveBeenCalled();
      expect(updateWhere).not.toHaveBeenCalled();
    });

    it("refuses even when public registration is enabled", async () => {
      const { service, insertValues } = serviceFor({
        passkeys: [{ id: "p1" }],
        users: [EXISTING_USER],
        publicRegistration: true,
      });

      await expect(
        service.resolveUser({
          context: JSON.stringify({ email: "existing@terminal.com" }),
        }),
      ).rejects.toThrow("already exists");

      expect(insertValues).not.toHaveBeenCalled();
    });

    it("matches the email case-insensitively and still refuses", async () => {
      const { service } = serviceFor({
        passkeys: [{ id: "p1" }],
        users: [EXISTING_USER],
      });

      await expect(
        service.resolveUser({
          context: JSON.stringify({ email: "  Existing@Terminal.com " }),
        }),
      ).rejects.toBeInstanceOf(RegistrationDeniedError);
    });

    it("attaches a passkey to an existing account when an administrator issued an invitation", async () => {
      const { service, updateWhere, insertValues } = serviceFor({
        passkeys: [{ id: "p1" }],
        users: [EXISTING_USER],
        invitation: { ...VALID_INVITATION, email: "existing@terminal.com" },
      });

      const user = await service.resolveUser({
        context: JSON.stringify({
          email: "existing@terminal.com",
          inviteToken: "valid_token",
        }),
      });

      expect(user.id).toBe("u_2");
      expect(updateWhere).toHaveBeenCalled(); // invitation marked used
      expect(insertValues).not.toHaveBeenCalled(); // no duplicate user
    });
  });

  describe("new accounts", () => {
    it("requires an invite token when public registration is disabled", async () => {
      const { service } = serviceFor({ passkeys: [{ id: "p1" }], users: [] });

      await expect(
        service.resolveUser({ context: JSON.stringify({ email: "newuser@terminal.com" }) }),
      ).rejects.toThrow("Registration is invite-only");
    });

    it("validates and consumes an invitation", async () => {
      const { service, updateWhere, insertValues } = serviceFor({
        passkeys: [{ id: "p1" }],
        users: [],
        invitation: VALID_INVITATION,
      });

      const user = await service.resolveUser({
        context: JSON.stringify({ email: "invited@terminal.com", inviteToken: "valid_token" }),
      });

      expect(user.email).toBe("invited@terminal.com");
      expect(user.role).toBe("admin");
      expect(updateWhere).toHaveBeenCalled(); // invitation marked used
      expect(insertValues).toHaveBeenCalled(); // user created
    });

    it("rejects an invitation designated for a different email", async () => {
      const { service, insertValues } = serviceFor({
        passkeys: [{ id: "p1" }],
        users: [],
        invitation: { ...VALID_INVITATION, email: "someone@else.com" },
      });

      await expect(
        service.resolveUser({
          context: JSON.stringify({ email: "invited@terminal.com", inviteToken: "valid_token" }),
        }),
      ).rejects.toThrow("designated for someone@else.com");

      expect(insertValues).not.toHaveBeenCalled();
    });

    it("rejects an expired invitation", async () => {
      const { service, insertValues } = serviceFor({
        passkeys: [{ id: "p1" }],
        users: [],
        invitation: { ...VALID_INVITATION, expiresAt: new Date(Date.now() - 1000) },
      });

      await expect(
        service.resolveUser({
          context: JSON.stringify({ email: "invited@terminal.com", inviteToken: "valid_token" }),
        }),
      ).rejects.toThrow("expired");

      expect(insertValues).not.toHaveBeenCalled();
    });

    it("rejects an invitation that was already consumed", async () => {
      const { service, insertValues } = serviceFor({
        passkeys: [{ id: "p1" }],
        users: [],
        invitation: null, // `usedAt IS NULL` filter matched nothing
      });

      await expect(
        service.resolveUser({
          context: JSON.stringify({ email: "invited@terminal.com", inviteToken: "used_token" }),
        }),
      ).rejects.toThrow("Invalid or already used");

      expect(insertValues).not.toHaveBeenCalled();
    });

    it("creates a standard user when public registration is enabled", async () => {
      const { service, insertValues } = serviceFor({
        passkeys: [{ id: "p1" }],
        users: [],
        publicRegistration: true,
      });

      const user = await service.resolveUser({
        context: JSON.stringify({ email: "anyone@terminal.com" }),
      });

      expect(user.role).toBe("user");
      expect(user.email).toBe("anyone@terminal.com");
      expect(insertValues).toHaveBeenCalled();
    });
  });

  describe("locked-out deployments (user rows remain, no passkeys)", () => {
    it("refuses to let an unauthenticated visitor claim a matching account", async () => {
      const { service, updateWhere } = serviceFor({
        passkeys: [],
        users: [EXISTING_USER],
      });

      await expect(
        service.resolveUser({ context: JSON.stringify({ email: "existing@terminal.com" }) }),
      ).rejects.toThrow("no registered passkeys");

      expect(updateWhere).not.toHaveBeenCalled();
    });

    it("does not promote a matching account when recovery is disabled and an invite is present", async () => {
      // The recovery message wins: an invitation cannot substitute for operator
      // consent on a deployment with no credentials.
      const { service } = serviceFor({
        passkeys: [],
        users: [EXISTING_USER],
        invitation: { ...VALID_INVITATION, email: "existing@terminal.com" },
      });

      await expect(
        service.resolveUser({
          context: JSON.stringify({
            email: "existing@terminal.com",
            inviteToken: "valid_token",
          }),
        }),
      ).rejects.toThrow("no registered passkeys");
    });

    it("promotes the matching account to admin when ALLOW_PASSKEY_RECOVERY is set", async () => {
      const { service, updateWhere } = serviceFor({
        passkeys: [],
        users: [EXISTING_USER],
        allowRecovery: true,
      });

      const user = await service.resolveUser({
        context: JSON.stringify({ email: "existing@terminal.com" }),
      });

      expect(user.role).toBe("admin");
      expect(updateWhere).toHaveBeenCalled();
    });

    it("still refuses a non-matching email when recovery is enabled", async () => {
      const { service } = serviceFor({
        passkeys: [],
        users: [EXISTING_USER],
        allowRecovery: true,
      });

      await expect(
        service.resolveUser({ context: JSON.stringify({ email: "attacker@elsewhere.com" }) }),
      ).rejects.toThrow("no registered passkeys");
    });
  });
});
