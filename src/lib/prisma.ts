import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as { prisma: PrismaClient | undefined };

// Quiet mode (npm run dev -- --quiet) hides the SQL query log as well.
// Errors and warnings always stay on.
const QUIET = ["1", "true", "yes", "on"].includes(
  String(process.env.QUIET || "").toLowerCase()
);

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: QUIET ? ["warn", "error"] : ["query", "info", "warn", "error"],
  });

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;