import { readFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { getDatabasePool } from "@/lib/db";
import { randomBytes, scrypt } from "node:crypto";

async function setupOwner() {
  const webRoot = dirname(fileURLToPath(import.meta.url));
  // Load env
  for (const line of (await readFile(join(webRoot, ".env.local"), "utf8")).split(/\r?\n/)) {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (match && !process.env[match[1]]) process.env[match[1]] = match[2];
  }

  const pool = getDatabasePool();
  
  try {
    // Step 1: Check current state
    const [[owner]] = await pool.query("SELECT owner_user_id FROM app_instance WHERE id=1");
    console.log("Current owner_user_id:", owner.owner_user_id);
    
    if (owner.owner_user_id === null) {
      // Step 2: Re-register owner
      console.log("Owner is NULL, re-registering...");
      
      // Generate a user ID
      const ownerUserId = "usr-" + Math.floor(Math.random() * 1000000);
      
      // Hash password using the same method as auth.ts
      const SCRYPT_N = 32768;
      const SCRYPT_R = 8;
      const SCRYPT_P = 1;
      
      const salt = randomBytes(16);
      const derivedKey = await new Promise<Buffer>((resolve, reject) => {
        scrypt("password1234567", salt, 64, 
          { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P, maxmem: 64 * 1024 * 1024 }, 
          (err, key) => { if (err) reject(err); else resolve(key); });
      });
      
      const passwordHash = ["scrypt", SCRYPT_N, SCRYPT_R, SCRYPT_P, 
        salt.toString("base64url"), derivedKey.toString("base64url")].join("$");
      
      // Insert user
      await pool.execute(
        "INSERT INTO app_users (id, email, display_name, password_hash) VALUES (?, ?, ?, ?)",
        [ownerUserId, "admin@investrack.id", "Admin", passwordHash]
      );
      console.log("User created:", ownerUserId);
      
      // Set as owner
      await pool.execute("UPDATE app_instance SET owner_user_id = ? WHERE id = 1", [ownerUserId]);
      console.log("Owner set in app_instance");
      
      // Create session
      const token = Math.random().toString(36).substring(2);
      const tokenDigest = Buffer.from(token, "utf8").toString("base64url");
      await pool.execute(
        "INSERT INTO auth_sessions (id, user_id, token_hash, expires_at) VALUES (?, ?, ?, DATE_ADD(UTC_TIMESTAMP(6), INTERVAL 604800 SECOND))",
        [Math.random().toString(36).substring(2, 24), ownerUserId, tokenDigest]
      );
      console.log("Session created");
    } else {
      console.log("Owner already registered:", owner.owner_user_id);
    }
  } catch (e) {
    console.error("Error:", e.message);
  } finally {
    await pool.end();
  }
}

setupOwner();
