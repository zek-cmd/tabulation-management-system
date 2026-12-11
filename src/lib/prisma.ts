import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as { prisma: PrismaClient | undefined };

// Quiet mode (npm run dev -- --quiet) hides the SQL query log as well.
// Errors and warnings always stay on.
const QUIET = ["1", "true", "yes", "on"].includes(
  String(process.env.QUIET || "").toLowerCase()
);

// Printing every SQL query to the console slowed the server down badly: a
// single page load wrote hundreds of lines. The query log now stays off unless
// PRISMA_LOG=1 is set, which is the only time it is really needed.
const LOG_QUERIES = ["1", "true", "yes", "on"].includes(
  String(process.env.PRISMA_LOG || "").toLowerCase()
);

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: QUIET
      ? ["warn", "error"]
      : LOG_QUERIES
        ? ["query", "info", "warn", "error"]
        : ["warn", "error"],
  });

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;