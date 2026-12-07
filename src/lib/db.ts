import "server-only";
import { Prisma, PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma = globalForPrisma.prisma ?? new PrismaClient({ log: ["error"] });

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;

/**
 * True when the error means "the database cannot serve this right now" rather than
 * "this request was wrong": unreachable host, refused credentials, or tables that do not
 * exist because migrations never ran. Callers answer 503, so the visitor is told the
 * system cannot save answers yet instead of being shown a generic failure.
 */
export function isDatabaseUnavailable(e: unknown): boolean {
  if (e instanceof Prisma.PrismaClientInitializationError) return true;
  if (e instanceof Prisma.PrismaClientKnownRequestError) {
    // P1xxx: connection, authentication, timeout. P2021 / P2022: missing table or column,
    // i.e. a database that exists but was never migrated — a replaced database, typically.
    return e.code.startsWith("P1") || e.code === "P2021" || e.code === "P2022";
  }
  return false;
}
