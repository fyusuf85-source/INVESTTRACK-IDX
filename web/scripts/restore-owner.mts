import { readFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import type { RowDataPacket } from "mysql2/promise";
import { createHash } from "node:crypto";
import { getDatabasePool } from "@/lib/db";

const webRoot = dirname(dirname(fileURLToPath(import.meta.url)));
for (const line of (await readFile(join(webRoot, ".env.local"), "utf8")).split(/\r?\n/)) {
  const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (match && !process.env[match[1]]) process.env[match[1]] = match[2];
}

const args = process.argv.slice(2);
const emailArg = args.find((arg) => arg.startsWith("--email="));
const apply = args.includes("--apply");
const copyPassword = args.includes("--copy-password-from-current-owner");
const force = args.includes("--force");

if (!emailArg) {
  console.error("Penggunaan: npx tsx scripts/restore-owner.mts --email=<email> [--apply] [--copy-password-from-current-owner] [--force]");
  process.exit(1);
}
const email = emailArg.slice("--email=".length).trim().toLowerCase();

type UserRow = RowDataPacket & { id: string; email: string; display_name: string; password_hash: string | null; is_active: number };
type OwnerRow = RowDataPacket & { owner_user_id: string | null };
type CountRow = RowDataPacket & { n: number };

const pool = getDatabasePool();
try {
  const [[instance]] = await pool.execute<OwnerRow[]>("SELECT owner_user_id FROM app_instance WHERE id = 1 FOR UPDATE");
  const [targetRows] = await pool.execute<UserRow[]>(
    "SELECT id, email, display_name, password_hash, is_active FROM app_users WHERE email = ? LIMIT 1",
    [email],
  );
  const target = targetRows[0];
  if (!target) throw new Error(`Akun ${email} tidak ditemukan.`);
  if (!target.is_active) throw new Error(`Akun ${email} sedang nonaktif.`);

  const currentOwnerId = instance?.owner_user_id ?? null;
  if (currentOwnerId === target.id) {
    console.log(`${email} sudah menjadi pemilik aktif. Tidak ada perubahan.`);
    process.exit(0);
  }

  const [currentRows] = currentOwnerId
    ? await pool.execute<UserRow[]>(
        "SELECT id, email, display_name, password_hash, is_active FROM app_users WHERE id = ? LIMIT 1",
        [currentOwnerId],
      )
    : [[] as UserRow[]];
  const currentOwner = (currentRows as UserRow[])[0] ?? null;

  const dataTables = ["stock_trades", "stock_positions", "cash_flow_events", "dividend_events", "rights_events"];
  let currentOwnerData = 0;
  if (currentOwner) {
    for (const table of dataTables) {
      const [[count]] = await pool.execute<CountRow[]>(`SELECT COUNT(*) AS n FROM ${table} WHERE user_id = ?`, [currentOwner.id]);
      currentOwnerData += Number(count.n);
    }
  }

  if (currentOwner && currentOwnerData > 0 && !force) {
    throw new Error(
      `Pemilik saat ini (${currentOwner.email}) masih memiliki ${currentOwnerData} baris data. Gunakan --force hanya setelah data tersebut dipindahkan atau diarsipkan.`,
    );
  }

  console.log("Rencana pemulihan pemilik:");
  console.log(`- Pemilik sekarang : ${currentOwner ? `${currentOwner.email} (${currentOwner.id})` : "(belum ada)"}`);
  console.log(`- Pemilik baru     : ${target.email} (${target.id})`);
  console.log(`- Data milik baru  : ${dataTables.join(", ")}`);
  console.log(`- Password         : ${copyPassword ? "disalin dari pemilik sekarang" : "tetap seperti saat ini"}`);
  console.log(`- Sesi aktif       : semua sesi dicabut`);
  console.log(`- Akun lama        : ${currentOwner ? "dinonaktifkan jika tidak memiliki data" : "tidak ada"}`);

  if (!apply) {
    console.log("\nDry run. Jalankan ulang dengan --apply untuk menerapkan.");
    process.exit(0);
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [locked] = await connection.execute<OwnerRow[]>("SELECT owner_user_id FROM app_instance WHERE id = 1 FOR UPDATE");
    if ((locked[0]?.owner_user_id ?? null) !== currentOwnerId) {
      throw new Error("Pemilik berubah saat proses berjalan. Ulangi pemeriksaan.");
    }

    if (copyPassword) {
      if (!currentOwner?.password_hash) throw new Error("Pemilik sekarang tidak memiliki password yang dapat disalin.");
      await connection.execute("UPDATE app_users SET password_hash = ? WHERE id = ?", [currentOwner.password_hash, target.id]);
    }
    await connection.execute("UPDATE app_instance SET owner_user_id = ? WHERE id = 1", [target.id]);
    await connection.execute("UPDATE auth_sessions SET revoked_at = UTC_TIMESTAMP(6) WHERE revoked_at IS NULL");
    await connection.execute("DELETE FROM auth_login_limits WHERE email_hash = ?", [createHash("sha256").update(target.email, "utf8").digest()]);

    if (currentOwner && currentOwnerData === 0) {
      await connection.execute("UPDATE app_users SET is_active = FALSE WHERE id = ?", [currentOwner.id]);
    }

    await connection.execute(
      `INSERT INTO audit_events (user_id, actor_user_id, entity_type, entity_id, action, before_state, after_state)
       VALUES (?, ?, 'app_instance', 'owner', 'owner_recovered', ?, ?)`,
      [
        target.id,
        target.id,
        JSON.stringify({ ownerUserId: currentOwnerId }),
        JSON.stringify({
          ownerUserId: target.id,
          email: target.email,
          previousOwner: currentOwner ? { id: currentOwner.id, email: currentOwner.email, deactivated: currentOwnerData === 0 } : null,
          passwordCopied: copyPassword,
        }),
      ],
    );

    await connection.commit();
    console.log(`\nPemilik dipulihkan ke ${target.email}. Silakan masuk kembali.`);
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
} catch (error) {
  console.error("Pemulihan pemilik gagal:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await pool.end();
}
