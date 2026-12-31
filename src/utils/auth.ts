import jwt from "jsonwebtoken";
import argon2 from "argon2";
import { env } from "../config/env";


export interface TokenPayload {
  userId: string;
  email: string;
  globalRole: string;
  orgId?: string;
  orgRole?: string;
  hotelId?: string;
  hotelRole?: string;
  /** Issue date in seconds, added by the JWT library */
  iat?: number;
}

/**
 * Hashes a plain text password using Argon2id (OWASP recommended).
 * @param password Plain text password
 */
export async function hashPassword(password: string): Promise<string> {
  return await argon2.hash(password, {
    type: argon2.argon2id,
    memoryCost: 2 ** 16,
    timeCost: 3,
    parallelism: 1,
  });
}

/**
 * Verifies a plain text password against an Argon2 hash.
 * @param hash Argon2 password hash
 * @param plain Plain text password
 */
export async function verifyPassword(hash: string, plain: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, plain);
  } catch (err) {
    return false;
  }
}

/**
 * Generates a signed JWT Access Token.
 * @param payload Token Payload containing User and Tenant Context
 */
export function generateToken(payload: TokenPayload): string {
  return jwt.sign(payload, env.JWT_SECRET, { expiresIn: env.JWT_EXPIRES_IN as any });
}

/**
 * Verifies and decodes a JWT token.
 * @param token JWT token string
 */
export function verifyToken(token: string): TokenPayload | null {
  try {
    return jwt.verify(token, env.JWT_SECRET) as TokenPayload;
  } catch (err) {
    return null;
  }
}

/**
 * Signed link to choose a password (forgotten password or invitation).
 * The current hash is part of the key, so the link stops working once the password has changed.
 */
export function createPasswordToken(user: { id: string; passwordHash: string }, expiresIn: "1h" | "7d"): string {
  return jwt.sign({}, env.JWT_SECRET + user.passwordHash, { subject: user.id, expiresIn });
}

export function readPasswordTokenUserId(token: string): string | null {
  const decoded = jwt.decode(token);
  return decoded && typeof decoded === "object" && typeof decoded.sub === "string" ? decoded.sub : null;
}

export function isPasswordTokenValid(token: string, user: { id: string; passwordHash: string }): boolean {
  try {
    jwt.verify(token, env.JWT_SECRET + user.passwordHash, { subject: user.id });
    return true;
  } catch {
    return false;
  }
}
