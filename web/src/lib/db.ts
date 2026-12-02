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
    globalForMysql.mysqlPool = mysql.createPool(connectionString);
    globalForMysql.mysqlPool.on("connection", (connection) => {
      void connection.query("SET time_zone = '+00:00'");
    });
  }

  return globalForMysql.mysqlPool;
}
