/**
 * apps/web — Passkey registration resolver & user lifecycle service.
 * Handles Master Admin zero-user bootstrap, invitation verification, and user creation.
 */
import { eq, and, isNull } from "drizzle-orm";
import { schema, type AppDb } from "../db/client";

export interface ParsedRegistrationPayload {
  email?: string;
  name?: string;
  inviteToken?: string;
  isBootstrap?: boolean;
}

export interface RegistrationUserResult {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  role?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export class PasskeyRegistrationService {
  constructor(private readonly db: AppDb) {}

  /**
   * Resolves or provisions a user record during WebAuthn passkey registration.
   */
  async resolveUser(params: {
    context?: unknown;
    ctx?: unknown;
  }): Promise<RegistrationUserResult> {
    const payload = this.parsePayload(params.context, params.ctx);
    const email = payload.email?.trim().toLowerCase();
    const name = payload.name?.trim() || email?.split("@")[0] || "Trader";

    if (!email) {
      throw new Error("Email is required for passkey registration");
    }

    const [allPasskeys, allUsers] = await Promise.all([
      this.db.select({ id: schema.passkey.id }).from(schema.passkey).all(),
      this.db.select().from(schema.user).all(),
    ]);

    const isFirstPasskey = allPasskeys.length === 0;
    const existingUser = allUsers.find((u: typeof schema.user.$inferSelect) => u.email.toLowerCase() === email);

    // 1. Zero-User Bootstrap: First passkey registrant is promoted/created as Master Admin
    if (isFirstPasskey) {
      return this.handleMasterAdminBootstrap(email, name, existingUser);
    }

    // 2. Existing user adding another passkey credential
    if (existingUser) {
      return existingUser;
    }

    // 3. New user registration: check invitation vs public access
    const role = await this.resolveRoleForNewUser(payload.inviteToken, email);
    return this.createNewUser(email, name, role);
  }

  /**
   * Parses incoming context payload from Better Auth registration request.
   */
  private parsePayload(context: unknown, ctx?: unknown): ParsedRegistrationPayload {
    let parsed: ParsedRegistrationPayload = {};

    if (typeof context === "string") {
      try {
        parsed = JSON.parse(context);
      } catch {
        parsed = { email: context };
      }
    } else if (typeof context === "object" && context !== null) {
      parsed = { ...(context as ParsedRegistrationPayload) };
    }

    // Fallback: check query parameters attached to Better Auth context
    if (!parsed.email && ctx && typeof ctx === "object" && "query" in ctx) {
      const q = (ctx as Record<string, any>).query;
      if (q?.context) {
        try {
          parsed = { ...parsed, ...JSON.parse(q.context) };
        } catch {
          parsed.email = q.context;
        }
      }
      if (q?.email) parsed.email = q.email;
      if (q?.name) parsed.name = q.name;
    }

    return parsed;
  }

  /**
   * Promotes an existing user or creates a new Master Admin.
   */
  private async handleMasterAdminBootstrap(
    email: string,
    name: string,
    existingUser?: RegistrationUserResult,
  ): Promise<RegistrationUserResult> {
    if (existingUser) {
      await this.db
        .update(schema.user)
        .set({ role: "admin", updatedAt: new Date() })
        .where(eq(schema.user.id, existingUser.id));
      return { ...existingUser, role: "admin", updatedAt: new Date() };
    }

    const adminUser: RegistrationUserResult = {
      id: crypto.randomUUID(),
      name,
      email,
      emailVerified: true,
      role: "admin",
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    await this.db.insert(schema.user).values(adminUser);
    return adminUser;
  }

  /**
   * Determines the user role, verifying single-use invitation token if public registration is disabled.
   */
  private async resolveRoleForNewUser(inviteToken: string | undefined, email: string): Promise<string> {
    const isPublic = await this.isPublicRegistrationAllowed();
    if (isPublic) {
      return "user";
    }

    if (!inviteToken) {
      throw new Error("Registration is invite-only. A valid invitation token is required.");
    }

    const invitation = await this.db
      .select()
      .from(schema.invitations)
      .where(
        and(
          eq(schema.invitations.token, inviteToken),
          isNull(schema.invitations.usedAt),
        ),
      )
      .get();

    if (!invitation) {
      throw new Error("Invalid or expired invitation token.");
    }

    if (invitation.expiresAt < new Date()) {
      throw new Error("Invitation token has expired.");
    }

    if (invitation.email && invitation.email.toLowerCase() !== email) {
      throw new Error(`Invitation is designated for ${invitation.email}`);
    }

    // Mark invitation token as consumed
    await this.db
      .update(schema.invitations)
      .set({ usedAt: new Date() })
      .where(eq(schema.invitations.id, invitation.id));

    return invitation.role || "user";
  }

  /**
   * Checks if public self-registration is enabled in system settings.
   */
  private async isPublicRegistrationAllowed(): Promise<boolean> {
    try {
      const setting = await this.db
        .select()
        .from(schema.systemSettings)
        .where(eq(schema.systemSettings.key, "allowPublicRegistration"))
        .get();
      return setting?.value === "true";
    } catch {
      return false;
    }
  }

  /**
   * Inserts a new user record into D1.
   */
  private async createNewUser(
    email: string,
    name: string,
    role: string,
  ): Promise<RegistrationUserResult> {
    const newUser: RegistrationUserResult = {
      id: crypto.randomUUID(),
      name,
      email,
      emailVerified: true,
      role,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    await this.db.insert(schema.user).values(newUser);
    return newUser;
  }
}
