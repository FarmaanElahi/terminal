import { describe, expect, it, vi } from "vitest";
import { PasskeyRegistrationService } from "../registration.js";

describe("PasskeyRegistrationService", () => {
  it("throws an error when email is missing", async () => {
    const mockDb = {
      select: vi.fn(),
    } as any;

    const service = new PasskeyRegistrationService(mockDb);
    await expect(
      service.resolveUser({ context: JSON.stringify({}) }),
    ).rejects.toThrow("Email is required for passkey registration");
  });

  it("creates master admin when 0 passkeys exist in the system", async () => {
    const insertValues = vi.fn().mockResolvedValue(undefined);
    const mockDb = {
      select: vi.fn().mockReturnValue({
        from: vi.fn().mockReturnValue({
          all: vi
            .fn()
            .mockResolvedValueOnce([]) // 0 passkeys
            .mockResolvedValueOnce([]), // 0 users
        }),
      }),
      insert: vi.fn().mockReturnValue({
        values: insertValues,
      }),
    } as any;

    const service = new PasskeyRegistrationService(mockDb);
    const user = await service.resolveUser({
      context: JSON.stringify({ email: "admin@terminal.com", name: "Master Admin" }),
    });

    expect(user.role).toBe("admin");
    expect(user.email).toBe("admin@terminal.com");
    expect(user.name).toBe("Master Admin");
    expect(insertValues).toHaveBeenCalled();
  });

  it("promotes existing user to admin during zero-passkey bootstrap", async () => {
    const existingUser = {
      id: "u_1",
      email: "trader@terminal.com",
      name: "Existing Trader",
      role: "user",
      emailVerified: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const updateWhere = vi.fn().mockResolvedValue(undefined);
    const mockDb = {
      select: vi.fn().mockReturnValue({
        from: vi.fn().mockReturnValue({
          all: vi
            .fn()
            .mockResolvedValueOnce([]) // 0 passkeys
            .mockResolvedValueOnce([existingUser]), // 1 existing user
        }),
      }),
      update: vi.fn().mockReturnValue({
        set: vi.fn().mockReturnValue({
          where: updateWhere,
        }),
      }),
    } as any;

    const service = new PasskeyRegistrationService(mockDb);
    const user = await service.resolveUser({
      context: JSON.stringify({ email: "trader@terminal.com" }),
    });

    expect(user.role).toBe("admin");
    expect(updateWhere).toHaveBeenCalled();
  });

  it("returns existing user when passkeys already exist", async () => {
    const existingUser = {
      id: "u_2",
      email: "existing@terminal.com",
      name: "Existing User",
      role: "user",
      emailVerified: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const mockDb = {
      select: vi.fn().mockReturnValue({
        from: vi.fn().mockReturnValue({
          all: vi
            .fn()
            .mockResolvedValueOnce([{ id: "p1" }]) // 1 passkey exists
            .mockResolvedValueOnce([existingUser]),
        }),
      }),
    } as any;

    const service = new PasskeyRegistrationService(mockDb);
    const user = await service.resolveUser({
      context: JSON.stringify({ email: "existing@terminal.com" }),
    });

    expect(user.id).toBe("u_2");
  });

  it("requires invite token when public registration is disabled", async () => {
    const mockDb = {
      select: vi.fn().mockReturnValue({
        from: vi.fn().mockReturnValue({
          all: vi
            .fn()
            .mockResolvedValueOnce([{ id: "p1" }]) // 1 passkey exists
            .mockResolvedValueOnce([]), // 0 existing user match
          where: vi.fn().mockReturnValue({
            get: vi.fn().mockResolvedValue(null), // allowPublicRegistration not set
          }),
        }),
      }),
    } as any;

    const service = new PasskeyRegistrationService(mockDb);
    await expect(
      service.resolveUser({
        context: JSON.stringify({ email: "newuser@terminal.com" }),
      }),
    ).rejects.toThrow("Registration is invite-only");
  });

  it("validates and consumes invitation for new user", async () => {
    const validInvite = {
      id: "inv_1",
      token: "valid_token",
      email: null,
      role: "admin",
      expiresAt: new Date(Date.now() + 86400000), // tomorrow
      usedAt: null,
    };

    const updateWhere = vi.fn().mockResolvedValue(undefined);
    const insertValues = vi.fn().mockResolvedValue(undefined);

    const mockDb = {
      select: vi.fn().mockReturnValue({
        from: vi.fn().mockReturnValue({
          all: vi
            .fn()
            .mockResolvedValueOnce([{ id: "p1" }]) // passkeys exist
            .mockResolvedValueOnce([]), // no existing user
          where: vi.fn().mockReturnValue({
            get: vi
              .fn()
              .mockResolvedValueOnce(null) // allowPublicRegistration = false
              .mockResolvedValueOnce(validInvite), // invitation query
          }),
        }),
      }),
      update: vi.fn().mockReturnValue({
        set: vi.fn().mockReturnValue({
          where: updateWhere,
        }),
      }),
      insert: vi.fn().mockReturnValue({
        values: insertValues,
      }),
    } as any;

    const service = new PasskeyRegistrationService(mockDb);
    const user = await service.resolveUser({
      context: JSON.stringify({
        email: "invited@terminal.com",
        inviteToken: "valid_token",
      }),
    });

    expect(user.email).toBe("invited@terminal.com");
    expect(user.role).toBe("admin");
    expect(updateWhere).toHaveBeenCalled(); // marked invitation used
    expect(insertValues).toHaveBeenCalled(); // created user
  });
});
