/**
 * apps/web — Passkey registration resolver & user lifecycle service.
 * Handles Master Admin zero-user bootstrap, invitation verification, and user creation.
 *
 * Authorization invariant:
 * A passkey may only be bound to an account that already exists when the request
 * proves authority over it. Better Auth resolves the signed-in user itself and
 * never calls this resolver while a session is present, so every path below is
 * unauthenticated. A matching email address is never proof of ownership: it is
 * public knowledge, so treating it as authority lets anyone attach their own
 * authenticator to an existing account.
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

export interface PasskeyRegistrationOptions {
  /**
   * Break-glass recovery for a locked-out deployment (user rows remain, all
   * passkeys deleted). Off unless the operator opts in via
   * `ALLOW_PASSKEY_RECOVERY`, because enabling it lets an unauthenticated
   * registrant claim a matching existing account.
   */
  allowRecovery?: boolean;
}

/**
 * Thrown when a registration request is refused by policy. The auth boundary
 * maps it to HTTP 403 so the client sees the reason instead of an opaque 500.
 */
export class RegistrationDeniedError extends Error {
  readonly code = "REGISTRATION_DENIED";

  constructor(message: string) {
    super(message);
    this.name = "RegistrationDeniedError";
  }
}

export class PasskeyRegistrationService {
  constructor(
    private readonly db: AppDb,
    private readonly options: PasskeyRegistrationOptions = {},
  ) {}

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
      throw new RegistrationDeniedError("Email is required for passkey registration");
    }

    const [allPasskeys, allUsers] = await Promise.all([
      this.db.select({ id: schema.passkey.id }).from(schema.passkey).all(),
      this.db.select().from(schema.user).all(),
    ]);

    const hasPasskeys = allPasskeys.length > 0;
    const existingUser = allUsers.find((u: typeof schema.user.$inferSelect) => u.email.toLowerCase() === email);

    // 1. Cold start: a genuinely empty deployment promotes its first registrant
    //    to Master Admin. Both tables must be empty; a user row without a
    //    passkey is a locked-out account, not an unclaimed one.
    if (!hasPasskeys && allUsers.length === 0) {
      return this.handleMasterAdminBootstrap(email, name);
    }

    // 2. Locked out: user rows remain but every passkey is gone, so nobody can
    //    sign in to issue an invitation. Claiming the account here would hand it
    //    to whoever knows the email, so recovery is a deliberate operator action.
    if (!hasPasskeys && allUsers.length > 0) {
      if (this.options.allowRecovery && existingUser) {
        return this.handleMasterAdminBootstrap(email, name, existingUser);
      }
      throw new RegistrationDeniedError(
        "This deployment has no registered passkeys. Recover access by enabling ALLOW_PASSKEY_RECOVERY and registering with the email of an existing account.",
      );
    }

    // 3. Invitation-gated registration. An invitation is mandatory to attach to
    //    an account that already exists, and to create any account while public
    //    registration is disabled.
    const isPublicRegistration = await this.isPublicRegistrationAllowed();
    const requiresInvitation = Boolean(existingUser) || !isPublicRegistration;

    let invitationRole: string | null = null;
    if (requiresInvitation) {
      if (!payload.inviteToken) {
        throw new RegistrationDeniedError(
          existingUser
            ? "An account with this email already exists. Sign in with an existing passkey, or ask an administrator for an invitation token."
            : "Registration is invite-only. A valid invitation token is required.",
        );
      }
      invitationRole = await this.consumeInvitation(payload.inviteToken, email);
    }

    if (existingUser) {
      return existingUser;
    }

    return this.createNewUser(email, name, invitationRole || "user");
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
   * Verifies a single-use invitation token and marks it consumed.
   * The token is the only artifact that authorizes attaching a credential to an
   * account the caller does not already control.
   */
  private async consumeInvitation(inviteToken: string, email: string): Promise<string> {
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
      throw new RegistrationDeniedError("Invalid or already used invitation token.");
    }

    if (invitation.expiresAt < new Date()) {
      throw new RegistrationDeniedError("Invitation token has expired.");
    }

    if (invitation.email && invitation.email.toLowerCase() !== email) {
      throw new RegistrationDeniedError(`Invitation is designated for ${invitation.email}`);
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
