# Better Auth with Passkeys (WebAuthn) Architecture

**Location:** `apps/web/src/server/auth/`  
**Runtime:** Worker runtime (Hono) + D1 + KV  
**Database Bindings:** `DB` (`terminal-prod` in prod / `terminal-local` in staging/dev)  
**Cache Bindings:** `CACHE` (`TERMINAL_PROD_CACHE` in prod / `TERMINAL_LOCAL_CACHE` in staging/dev)  
**Authentication Standard:** FIDO2 / WebAuthn Passkeys (Biometric / Touch ID / Face ID / Security Keys)  
**Auth Philosophy:** Strict Passwordless — **No passwords, No SSO, No email OTP**  
**Protected Surface:** Web SPA, `/api/*`, `/scan`, `/api/scan`, and `/feed` (WebSocket to `FeedDO`)  
**Client Surface:** Standalone Browser Tab + Chrome MV3 Sidepanel Iframe (`apps/extension`)  

---

## 1. Executive Summary & Design Goals

`@terminal/web` is a high-frequency trading platform requiring both bulletproof security and instant response times. This auth module replaces unauthenticated open access with an enterprise-grade, edge-native authentication layer:

1. **Strict Passwordless (Passkeys Only):** Eliminates phishing, credential stuffing, and third-party identity provider lock-in. Zero passwords or shared secrets exist anywhere in the database.
2. **Chrome MV3 Sidepanel Iframe Compatibility:** Overcomes the major barrier of cross-origin iframes in browser extensions by using Partitioned `HttpOnly; Secure; SameSite=None` cookies (CHIPS standard) alongside Bearer token support.
3. **KV-First Session Verification (0ms D1 Reads):** Session validations on high-frequency API endpoints (`/scan`, `/api/symbols`) and WebSocket connections (`/feed`) query KV first, completely eliminating D1 read round-trips and database quota burn.
4. **Adaptive Bootstrap & Invite-Only Registration:**
   - **Bootstrap Mode (0 users, 0 passkeys):** Automatically prompts the master administrator to register the primary passkey.
   - **Invite-Only Mode (Normal):** Public self-registration is closed. Only administrators can issue invite tokens.
   - **Dynamic Override:** The Admin Dashboard includes a real-time toggle to open or close public registration on demand.
   - **Email Is Not Identity:** Registration never binds a credential to an existing account on the strength of a matching email; see §5.4.
5. **Universal Endpoint Protection:** Secures all REST endpoints and interceptively validates the WebSocket upgrade handshake before any connection reaches Durable Objects (`FeedDO`).

---

## 2. Platform Architecture & Data Flow

```
                                  ┌────────────────────────────────────────────────────────┐
                                  │                     CLIENT LAYER                       │
                                  │                                                        │
┌───────────────────────────┐     │  ┌─────────────────────────┐  ┌──────────────────────┐ │
│  Chrome MV3 Sidepanel     │     │  │   Auth Guard / Login    │  │   Terminal Desktop   │ │
│  (apps/extension iframe)  │────►│  │   (Passkey / WebAuthn)  │  │   (React / Layout)   │ │
└───────────────────────────┘     │  └───────────┬─────────────┘  └──────────┬───────────┘ │
                                  │              │                           │             │
                                  └──────────────┼───────────────────────────┼─────────────┘
                                                 │ HTTPS                     │ WS / Fetch
                                                 ▼                           ▼
┌──────────────────────────────────────────────────────────────────────────────────────────┐
│                             CLOUDFLARE WORKERS (apps/web)                                │
│                                                                                          │
│  ┌────────────────────────────────────────────────────────────────────────────────────┐  │
│  │                                 Hono Server App                                    │  │
│  │                                                                                    │  │
│  │  ┌───────────────────────────┐  ┌───────────────────────────────────────────────┐  │  │
│  │  │   Better Auth Endpoint    │  │           Auth & Session Middleware           │  │  │
│  │  │    (/api/auth/*)          │  │     (Validates Cookie or Bearer Token)        │  │  │
│  │  │  - Passkey registration   │  └───────────────────────┬───────────────────────┘  │  │
│  │  │  - Passkey login          │                          │                          │  │
│  │  │  - Admin API & Invites    │                          │                          │  │
│  │  └─────────────┬─────────────┘                          │                          │  │
│  │                │                 ┌──────────────────────┼───────────────────────┐  │  │
│  │                │                 ▼                      ▼                       ▼  │  │
│  │                │          Protected APIs          /scan & /api/scan       WebSocket│  │
│  │                │       (/api/symbols, kite..)    (Scanner endpoints)    (/feed DO) │  │
│  └────────────────┼───────────────────────────────────────────────────────────────────┘  │
│                   │                                                                      │
│                   ▼ (Session Cache)                                                      │
│     ┌───────────────────────────┐                                                        │
│     │    KV Cache    │ (TERMINAL_PROD_CACHE / TERMINAL_LOCAL_CACHE)           │
│     │        (CACHE)            │ - Fast session validation without D1 reads             │
│     └─────────────┬─────────────┘                                                        │
│                   │ (Cache Miss / Writes / User & Passkey Records)                       │
│                   ▼                                                                      │
│     ┌───────────────────────────┐                                                        │
│     │    D1 (SQL)    │ (terminal-prod / terminal-local)                       │
│     │      (Drizzle ORM)        │ - Persistent users, passkeys, sessions, settings       │
│     └───────────────────────────┘                                                        │
└──────────────────────────────────────────────────────────────────────────────────────────┘
```

---

## 3. Database Schema (Drizzle ORM on D1)

The persistence model is managed via Drizzle ORM targeting D1 SQLite.

### 3.1 Tables Overview

| Table | Primary Key | Purpose | Key Columns |
|---|---|---|---|
| `users` | `id` (text) | Core identity record | `name`, `email`, `role` (`'admin'` \| `'user'`), `banned`, `banReason`, `banExpires`, timestamps |
| `sessions` | `id` (text) | Active user sessions | `userId` (FK), `token` (unique index), `expiresAt`, `ipAddress`, `userAgent`, timestamps |
| `accounts` | `id` (text) | Auth provider accounts | `userId` (FK), `accountId`, `providerId`, timestamps |
| `passkeys` | `id` (text) | WebAuthn credentials | `userId` (FK), `name`, `publicKey`, `credentialID` (unique), `counter`, `transports`, timestamps |
| `verifications` | `id` (text) | Ephemeral challenge nonces | `identifier`, `value`, `expiresAt`, timestamps |
| `invitations` | `id` (text) | Invite-only registration tokens | `email`, `token` (unique), `role`, `expiresAt`, `usedAt`, `createdBy` (FK), timestamps |
| `system_settings` | `key` (text) | Global runtime auth configuration | `key`, `value`, `updatedAt` (e.g. `allowPublicRegistration`) |

---

## 4. Cache & Performance Architecture (KV)

### 4.1 The High-Frequency Read Problem
Trading terminal users continuously execute scanner runs, switch timeframes, and stream order books. Querying D1 on every single HTTP and WebSocket request would:
1. Increase request latency by ~15–30 ms per call.
2. Rapidly deplete D1 daily read unit quotas.

### 4.2 The Solution: KV-First Secondary Storage with Strict Domain Prefixing
1. When Better Auth creates or refreshes a session, the session payload is immediately mirrored into KV (`CACHE`) with strict domain-scoped prefixes:
   ```
   Sessions:            "auth:session:{sessionToken}"
   Active User Index:   "auth:active-sessions:{userId}"
   Verifications:       "auth:verification:{challengeId}"
   Rate Limiting:       "auth:rate-limit:{key}"
   TTL:                 session.expiresAt (e.g. 7 days)
   ```
2. On every incoming request:
   - The Hono middleware checks `CACHE.get("auth:session:{token}")`.
   - **Cache Hit (~2–4 ms):** Session and user identity are populated directly into `c.set("user")` and `c.set("session")`. Zero D1 reads occur.
   - **Cache Miss:** Fall back to D1 via Better Auth, re-populate KV, and proceed.
3. On Logout / Session Revocation:
   - KV entries are deleted (`CACHE.delete("auth:session:{token}")` and `CACHE.delete("auth:active-sessions:{userId}")`).
   - D1 session record is deleted.

---

## 5. Security & Lifecycle Workflows

### 5.1 Zero-User Bootstrap (Admin Setup)
```mermaid
sequenceDiagram
    autonumber
    actor Admin as First User / Admin
    participant Client as Web Client (React)
    participant Hono as Hono Server (/api/auth)
    participant D1 as D1

    Client->>Hono: GET /api/auth/registration-status
    Hono->>D1: SELECT count(*) FROM users
    D1-->>Hono: 0 users
    Hono-->>Client: { hasUsers: false, allowRegistration: true }
    Client->>Client: Render "Register Master Admin Passkey"
    Admin->>Client: Enters Name & Email, taps "Register Passkey"
    Client->>Hono: POST /api/auth/passkey/generate-register-options
    Hono-->>Client: WebAuthn Challenge Options (rpID, userHandle)
    Client->>Admin: OS Biometric Prompt (Touch ID / Face ID / YubiKey)
    Admin-->>Client: Signed Public Key Credential
    Client->>Hono: POST /api/auth/passkey/verify-register
    Hono->>D1: INSERT user (role = 'admin') + INSERT passkey
    Hono-->>Client: 200 OK + Set Session Cookie (Partitioned)
```

### 5.2 Passkey Login (Passwordless Authentication)
```mermaid
sequenceDiagram
    autonumber
    actor User as Authenticated User
    participant Client as Web Client (React)
    participant Hono as Hono Server (/api/auth)
    participant KV as KV Cache
    participant D1 as D1

    User->>Client: Taps "Sign in with Passkey" (or Conditional UI autofill)
    Client->>Hono: POST /api/auth/passkey/generate-authenticate-options
    Hono-->>Client: WebAuthn Assertion Challenge
    Client->>User: OS Biometric Verification (Touch ID / Face ID)
    User-->>Client: Signed Assertion
    Client->>Hono: POST /api/auth/passkey/verify-authenticate
    Hono->>D1: Validate assertion signature against stored passkey publicKey
    Hono->>D1: INSERT new session
    Hono->>KV: PUT session:{token}
    Hono-->>Client: 200 OK + Set HttpOnly Partitioned Cookie
```

### 5.3 WebSocket Feed Protection (`/feed`)
1. Client establishes WebSocket connection:
   ```javascript
   const ws = new WebSocket(`wss://terminal-web.../feed?token=${encodeURIComponent(sessionToken)}`);
   ```
2. In `apps/web/src/server/routes/feed.ts`:
   - Inspects `Upgrade: websocket`.
   - Extracts session token from cookie OR query param `?token=...`.
   - Checks KV cache `session:{token}`.
   - If invalid/expired: Immediately rejects with `401 Unauthorized`.
   - If valid: Forwards connection directly to `FeedDO` Durable Object.

### 5.4 Passkey Registration Authorization

A passkey binds a credential to a `users.id`. The only place that decision is made is
`PasskeyRegistrationService.resolveUser` in `registration.ts`, reached from Better Auth's
`GET /api/auth/passkey/generate-register-options`. Verified registration
(`POST /api/auth/passkey/verify-registration`) does not re-resolve the identity: it replays the
`userId` captured in the challenge record, which is stored in D1 and read back through a signed,
single-use challenge cookie.

Better Auth calls the resolver **only when the request carries no session**. With a valid session
it binds the credential to `session.user.id` and rejects any mismatch at verification, so a
signed-in trader cannot target another account.

Because the resolver is reachable unauthenticated, an email address is explicitly *not* treated as
proof of ownership: it is public knowledge, and honouring it let anyone attach their own
authenticator to an existing account. A credential may only be bound to a pre-existing account
through one of these paths:

| Path | Authorization |
|---|---|
| Signed-in trader adds a credential | Session cookie (resolved by Better Auth, resolver not called) |
| Cold start, no users and no passkeys | Empty deployment; first registrant becomes Master Admin |
| Invitation token | Single-use, unexpired token issued by an admin; required for every new account while public registration is off, and for any account that already exists |
| Public registration enabled | New accounts only; an existing account still needs an invitation |

A deployment that still has user rows but no passkeys left is locked out by design, since nobody can
sign in to issue an invitation. Recovery is an explicit operator action: set
`ALLOW_PASSKEY_RECOVERY=true` (a secret, never a committed `var`), register, then remove it.

Refusals throw `RegistrationDeniedError`, which `auth.ts` maps to a `403` with the reason in the
body. Better Auth otherwise collapses thrown resolver errors into an empty `500`.

---

## 6. Chrome MV3 Sidepanel Iframe Compatibility

When loaded inside `@terminal/extension` (`apps/extension/src/sidepanel/App.tsx`), the web application runs inside a third-party iframe context:

1. **WebAuthn Permissions:** The iframe host must explicitly allow public key credential ceremonies:
   ```tsx
   <iframe
     ref={iframeRef}
     src={activeUrl}
     allow="publickey-credentials-get; publickey-credentials-create"
     className="w-full h-full border-0"
   />
   ```
2. **CHIPS Partitioned Cookies:** On production HTTPS origins, session cookies use `SameSite: "none"`, `Secure: true`, `HttpOnly: true`, and `Partitioned: true` to prevent modern Chrome privacy sandboxing from stripping session cookies inside cross-origin extension sidepanels.
3. **Fallback Bearer Header Support:** In addition to cookies, all server middleware accepts `Authorization: Bearer <token>`. The client stores the token in memory and attaches it to outbound API and WebSocket requests.

---

## 7. Environment-Driven Base URL & RP ID Configuration

To eliminate request header spoofing, proxy header ambiguity, and unexpected URL sniffing in edge environments:
1. **Zero Header Detection:** Neither `Origin`, `Host`, `X-Forwarded-Host`, nor `X-Forwarded-Proto` are used to determine the application's base URL or WebAuthn Relying Party ID (`rpID`).
2. **Configured via `BETTER_AUTH_URL`:**
   - Local Development (`.dev.vars`): `BETTER_AUTH_URL=http://localhost:5173`
   - Production Worker runtime: `BETTER_AUTH_URL=https://terminal.example.com`
3. **Cookie Attributes Adaptation:**
   - **Localhost (`http://localhost:*`):** Cookies are issued with `SameSite: "lax"`, `Secure: false`, and no `Domain` attribute (satisfying RFC 6265bis requirements so Chrome/Safari never drop local challenge cookies). Chrome withholds a `SameSite=Lax` cookie from a cross-site iframe, so requests from the extension side panel arrive without the session cookie. Set `AUTH_CROSS_SITE_COOKIES=true` (for example in `wrangler.local.jsonc`) to issue `SameSite: "none"`, `Secure: true` cookies on loopback instead. Chrome accepts a `Secure` cookie over `http://localhost`; leave the flag unset for Safari.
   - **Production (`https://*`):** Cookies are issued with `SameSite: "none"`, `Secure: true`, and `Partitioned: true` for cross-origin iframe security.
