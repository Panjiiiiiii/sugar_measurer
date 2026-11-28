import { randomInt } from "crypto";

// Ambiguous characters (0/O, 1/l/I) removed so the admin can read it out loud.
const UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const LOWER = "abcdefghijkmnopqrstuvwxyz";
const DIGITS = "23456789";
const SPECIAL = "!@#$%^&*-_=+?";
const ALL = UPPER + LOWER + DIGITS + SPECIAL;

function pick(chars: string) {
  return chars[randomInt(0, chars.length)];
}

/**
 * Strong temporary password (CSPRNG) that always satisfies the app's password
 * rules: >= 8 chars, a digit, a capital letter and a special character.
 */
export function generateTemporaryPassword(length = 16): string {
  const chars = [pick(UPPER), pick(LOWER), pick(DIGITS), pick(SPECIAL)];
  while (chars.length < length) chars.push(pick(ALL));

  // Fisher–Yates shuffle so the guaranteed classes are not always up front.
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(0, i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}
