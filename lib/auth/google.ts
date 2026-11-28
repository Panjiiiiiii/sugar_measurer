import { createHash } from "crypto";
import { OAuth2Client } from "google-auth-library";
import { jwtVerify, SignJWT } from "jose";

const client = new OAuth2Client();

export type GoogleIdentity = { email: string; sub: string; name: string };

export class GoogleConfigError extends Error {}

/**
 * Verifies a Google Identity Services ID token server-side (signature, issuer,
 * expiry, audience = GOOGLE_CLIENT_ID) and requires a verified email.
 * Returns null for any invalid token.
 */
export async function verifyGoogleCredential(credential: string): Promise<GoogleIdentity | null> {
  const audience = process.env.GOOGLE_CLIENT_ID;
  if (!audience) throw new GoogleConfigError("GOOGLE_CLIENT_ID is not configured");

  try {
    const ticket = await client.verifyIdToken({ idToken: credential, audience });
    const payload = ticket.getPayload();
    if (!payload?.sub || !payload.email || payload.email_verified !== true) return null;
    return {
      sub: payload.sub,
      email: payload.email.trim().toLowerCase(),
      name: payload.name?.trim() ?? "",
    };
  } catch {
    return null;
  }
}

// ── Short-lived "google_signup" token ───────────────────────────────────────
// Signed with a key *derived* from JWT_SECRET (not JWT_SECRET itself) so this
// token can never be replayed as a session cookie: middleware verifies the
// "token" cookie with the raw JWT_SECRET and would reject it.

const SIGNUP_AUDIENCE = "google_signup";
const SIGNUP_ISSUER = "sugar_measurer";
const SIGNUP_TTL = "10m";

function signupKey(): Uint8Array {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new GoogleConfigError("JWT secret is not configured");
  return new Uint8Array(createHash("sha256").update(`google_signup:${secret}`).digest());
}

export async function createGoogleSignupToken(identity: GoogleIdentity): Promise<string> {
  return new SignJWT({ email: identity.email, name: identity.name, purpose: SIGNUP_AUDIENCE })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(identity.sub)
    .setAudience(SIGNUP_AUDIENCE)
    .setIssuer(SIGNUP_ISSUER)
    .setIssuedAt()
    .setExpirationTime(SIGNUP_TTL)
    .sign(signupKey());
}

export async function verifyGoogleSignupToken(token: string): Promise<GoogleIdentity | null> {
  try {
    const { payload } = await jwtVerify(token, signupKey(), {
      algorithms: ["HS256"],
      audience: SIGNUP_AUDIENCE,
      issuer: SIGNUP_ISSUER,
    });
    if (
      payload.purpose !== SIGNUP_AUDIENCE ||
      typeof payload.sub !== "string" ||
      typeof payload.email !== "string"
    ) {
      return null;
    }
    return {
      sub: payload.sub,
      email: payload.email,
      name: typeof payload.name === "string" ? payload.name : "",
    };
  } catch (error) {
    if (error instanceof GoogleConfigError) throw error;
    return null;
  }
}
