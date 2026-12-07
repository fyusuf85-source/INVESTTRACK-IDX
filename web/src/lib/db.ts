import mysql, { type Pool } from "mysql2/promise";

const globalForMysql = globalThis as typeof globalThis & {
  mysqlPool?: Pool;
};

export function getDatabasePool(): Pool {
  const connectionString = process.env.DATABASE_URL;

  if (!connectionString) {
    throw new Error("DATABASE_URL is not configured");
  }

  if (!globalForMysql.mysqlPool) {
    // Every connection stores UTC (see the session time_zone below), so DATETIME
    // values must also be parsed as UTC. Without this the driver treats them as
    // local time and shifts job history by the server's offset.
    globalForMysql.mysqlPool = mysql.createPool({
      uri: connectionString,
      timezone: "Z",
    });
    globalForMysql.mysqlPool.on("connection", (connection) => {
      void connection.query("SET time_zone = '+00:00'");
    });
  }

  return globalForMysql.mysqlPool;
}
