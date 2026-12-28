import "server-only";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client";
import { ApiError } from "./config";

const globalDb = globalThis as unknown as { meshmindDb?: PrismaClient };
export function db() {
  if (globalDb.meshmindDb) return globalDb.meshmindDb;
  const url = process.env.DATABASE_URL;
  if (!url) throw new ApiError(503, "backend_not_configured");
  const adapter = new PrismaPg({
    connectionString: url, max: 1, connectionTimeoutMillis: 15000, idleTimeoutMillis: 30000,
  });
  const client = new PrismaClient({ adapter, transactionOptions: { maxWait: 15000, timeout: 15000 } });
  globalDb.meshmindDb = client;
  return client;
}

