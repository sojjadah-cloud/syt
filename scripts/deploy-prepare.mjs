// On the deployment platform, applies database migrations and creates the first staff
// account; locally it does nothing. Runs during `npm run build` and at container start
// (see Dockerfile). Safe to run repeatedly.
//
// Platform detection: Render sets RENDER=true, Railway sets RAILWAY_ENVIRONMENT. Neither
// exists on a developer machine, so `npm run build` locally skips all of this.
//
// It never fails the container. A missing variable or an unreachable database used to kill
// the start command, so every page answered 502 with the reason buried in the logs. Now it
// prints a banner and exits 0: the server starts, the logs are readable in the dashboard,
// and /api/submissions answers 503 so visitors are told answers cannot be saved yet.
import { execSync } from "node:child_process";

const platform = process.env.RENDER === "true" ? "Render" : process.env.RAILWAY_ENVIRONMENT ? "Railway" : null;
if (!platform) process.exit(0);

const line = "=".repeat(78);
const blocked = (headline, msg) => {
  console.error(
    `\n${line}\n[deploy-prepare] ${headline}\n[deploy-prepare] ${msg}\n` +
      `[deploy-prepare] The server is starting anyway, so the site answers instead of 502 —\n` +
      `[deploy-prepare] but no answer can be saved until this is fixed and the service redeployed.\n${line}\n`,
  );
  process.exit(0);
};

console.log(`[deploy-prepare] Running on ${platform}.`);

if (!process.env.DATABASE_URL) {
  blocked(
    "DATABASE_URL IS NOT SET.",
    "Create a Neon database and add its connection string to the service's variables (see README → Deploy).",
  );
}
if (!process.env.ADMIN_SESSION_SECRET || process.env.ADMIN_SESSION_SECRET.length < 32) {
  blocked(
    "ADMIN_SESSION_SECRET IS MISSING OR SHORTER THAN 32 CHARACTERS.",
    "Add it to the service's variables. Staff sign-in cannot work without it.",
  );
}

console.log("[deploy-prepare] Applying database migrations…");
try {
  execSync("npx prisma migrate deploy", { stdio: "inherit" });
} catch {
  blocked(
    "MIGRATIONS FAILED — THE DATABASE IS UNREACHABLE.",
    "DATABASE_URL may point at a database that no longer exists (Render deletes free databases after 30 days), " +
      "or the host or password is wrong. Verify the Neon connection string, then redeploy.",
  );
}

const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
const password = process.env.ADMIN_PASSWORD;
if (email && password && password.length < 12) {
  // Do not take the survey offline over this; just skip creating the account.
  console.warn("[deploy-prepare] WARNING: ADMIN_PASSWORD is shorter than 12 characters — staff account NOT created. Set a longer ADMIN_PASSWORD in the service's variables and redeploy.");
} else if (email && password) {
  const { PrismaClient } = await import("@prisma/client");
  const bcrypt = (await import("bcryptjs")).default;
  const prisma = new PrismaClient();
  try {
    const existing = await prisma.adminUser.findUnique({ where: { email } });
    if (existing) {
      console.log(`[deploy-prepare] Staff account ${email} already exists — left unchanged.`);
    } else {
      await prisma.adminUser.create({
        data: { email, name: process.env.ADMIN_NAME?.trim() || email, passwordHash: await bcrypt.hash(password, 12), roles: ["ADMIN"] },
      });
      console.log(`[deploy-prepare] Created staff account ${email}.`);
    }
  } finally {
    await prisma.$disconnect();
  }
} else {
  console.log("[deploy-prepare] ADMIN_EMAIL / ADMIN_PASSWORD not set — no staff account created.");
}
