import { readFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { NextRequest } from "next/server";
import { getDatabasePool } from "@/lib/db";

const webRoot = dirname(dirname(fileURLToPath(import.meta.url)));
for (const line of (await readFile(join(webRoot, ".env.local"), "utf8")).split(/\r?\n/)) {
  const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (match && !process.env[match[1]]) process.env[match[1]] = match[2];
}

const setupToken = process.env.SETUP_TOKEN ?? "87369664d94863a923581dfc898f13d1752e0cdf1374930ac609cde6ee155d36";

// Step 1: Register owner via setup API
async function registerOwner() {
  const pool = getDatabasePool();
  try {
    // Reset app_instance owner to null for clean start
    await pool.execute("UPDATE app_instance SET owner_user_id = NULL WHERE id = 1");
    console.log("Owner reset.");
  } catch (e) { console.log("Reset note:", e); }
  await pool.end();
}

registerOwner().then(() => console.log("Done resetting owner"));
