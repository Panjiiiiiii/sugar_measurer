/**
 * Create the first admin user (or any admin) from the command line.
 *
 * Run:
 *   npx tsx scripts/create-admin.ts --email admin@example.com --name "Admin" --password 'S3cure!Pass' [--location <id or name>]
 *
 * - The password must follow the app rules (min 8, a digit, a capital, a special char)
 *   and is stored as a bcrypt hash (cost 12).
 * - Every user needs a location; without --location the oldest location is used.
 * - Refuses to touch an existing email (nothing is overwritten).
 * - Tip: prefix the command with a space or clear your shell history afterwards,
 *   since the password is passed as an argument.
 */
import "dotenv/config";
import bcrypt from "bcrypt";
import { PrismaClient } from "../generated/prisma";
import { emailSchema, nameSchema, passwordSchema } from "../lib/auth/validation";

const prisma = new PrismaClient();

function readArgs(argv: string[]) {
  const args: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (!key.startsWith("--")) continue;
    const value = argv[i + 1];
    if (value === undefined || value.startsWith("--")) {
      throw new Error(`Missing value for ${key}`);
    }
    args[key.slice(2)] = value;
    i++;
  }
  return args;
}

function fail(message: string): never {
  console.error(`Error: ${message}`);
  console.error(
    'Usage: npx tsx scripts/create-admin.ts --email <email> --name "<name>" --password "<password>" [--location <id|name>]'
  );
  process.exit(1);
}

async function main() {
  const args = readArgs(process.argv.slice(2));

  const email = emailSchema.safeParse(args.email);
  if (!email.success) fail(email.error.issues[0].message);
  const name = nameSchema.safeParse(args.name);
  if (!name.success) fail(name.error.issues[0].message);
  const password = passwordSchema.safeParse(args.password);
  if (!password.success) fail(password.error.issues[0].message);

  const existing = await prisma.user.findFirst({
    where: { email: { equals: email.data, mode: "insensitive" } },
    select: { id: true, role: true },
  });
  if (existing) fail(`A user with email ${email.data} already exists (role: ${existing.role}).`);

  const location = args.location
    ? await prisma.location.findFirst({
        where: {
          OR: [{ id: args.location }, { name: { equals: args.location, mode: "insensitive" } }],
        },
        select: { id: true, name: true },
      })
    : await prisma.location.findFirst({ orderBy: { created_at: "asc" }, select: { id: true, name: true } });
  if (!location) fail(args.location ? `Location "${args.location}" not found.` : "No location exists yet.");

  const user = await prisma.user.create({
    data: {
      name: name.data,
      email: email.data,
      password: await bcrypt.hash(password.data, 12),
      role: "admin",
      status: "active",
      auth_provider: "local",
      email_verified_at: new Date(),
      location_id: location.id,
    },
    select: { id: true, email: true },
  });

  console.log(`Admin created: ${user.email} (id ${user.id}), location ${location.name}.`);
  console.log("Log in at /auth/login; you will land on /admin/dashboard.");
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
