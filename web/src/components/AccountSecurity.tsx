"use client";

import { FormEvent, useState } from "react";

type ChangePasswordResponse = {
  error?: string;
  sessionsRevoked?: number;
};

export function AccountSecurity({ displayName, email }: { displayName: string; email: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    const currentPassword = String(formData.get("currentPassword") ?? "");
    const newPassword = String(formData.get("newPassword") ?? "");
    const confirmPassword = String(formData.get("confirmPassword") ?? "");

    setError("");
    setMessage("");

    if (newPassword.length < 12) {
      setError("Kata sandi baru minimal 12 karakter.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("Konfirmasi kata sandi belum sama.");
      return;
    }
    if (newPassword === currentPassword) {
      setError("Kata sandi baru harus berbeda dari kata sandi saat ini.");
      return;
    }

    setBusy(true);
    try {
      const response = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const result = (await response.json()) as ChangePasswordResponse;
      if (!response.ok) {
        setError(result.error ?? "Kata sandi belum dapat diperbarui.");
        return;
      }
      form.reset();
      setMessage(
        result.sessionsRevoked && result.sessionsRevoked > 0
          ? `Kata sandi diperbarui. ${result.sessionsRevoked} sesi lain sudah dikeluarkan.`
          : "Kata sandi diperbarui.",
      );
    } catch {
      setError("Tidak dapat terhubung. Coba lagi.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="master-workspace">
      <div className="master-workspace-heading">
        <div>
          <p className="eyebrow">KEAMANAN AKUN</p>
          <h2>Akun &amp; keamanan</h2>
          <p>Kelola kata sandi akun pemilik data dan tinjau status sesi.</p>
        </div>
        <span className="master-record-total">Pemilik</span>
      </div>
      <div className="account-security-grid">
        <section className="master-editor">
          <div className="master-editor-heading">
            <span className="master-editor-plus">⚿</span>
            <div>
              <h3>Ubah kata sandi</h3>
              <p>Gunakan kata sandi yang unik dan tidak dipakai di layanan lain.</p>
            </div>
          </div>
          <form onSubmit={submit}>
            <label>
              Kata sandi saat ini
              <input name="currentPassword" type="password" autoComplete="current-password" maxLength={128} required />
            </label>
            <label>
              Kata sandi baru
              <input name="newPassword" type="password" autoComplete="new-password" minLength={12} maxLength={128} required />
              <span className="field-hint">Minimal 12 karakter.</span>
            </label>
            <label>
              Ulangi kata sandi baru
              <input name="confirmPassword" type="password" autoComplete="new-password" minLength={12} maxLength={128} required />
            </label>
            {error && <p className="form-message" role="alert">{error}</p>}
            {message && <p className="account-security-success" role="status">{message}</p>}
            <button className="primary-button" disabled={busy}>{busy ? "Menyimpan…" : "Perbarui kata sandi"}</button>
          </form>
        </section>

        <section className="account-security-info">
          <div className="master-directory-heading">
            <div>
              <h3>Akun aktif</h3>
              <p>Hanya akun pemilik yang dapat mengubah kata sandi.</p>
            </div>
          </div>
          <dl className="account-security-facts">
            <div><dt>Nama</dt><dd>{displayName}</dd></div>
            <div><dt>Email</dt><dd>{email}</dd></div>
            <div><dt>Sesi perangkat ini</dt><dd>Tetap masuk setelah kata sandi berubah.</dd></div>
            <div><dt>Sesi lain</dt><dd>Otomatis dikeluarkan setelah kata sandi berubah.</dd></div>
          </dl>
          <div className="account-security-note">
            <strong>Tips keamanan</strong>
            <ul>
              <li>Jangan bagikan kata sandi atau kunci setup kepada orang lain.</li>
              <li>Perbarui kata sandi secara berkala dan setelah memakai perangkat bersama.</li>
              <li>Perubahan kata sandi tercatat pada audit trail aplikasi.</li>
            </ul>
          </div>
        </section>
      </div>
    </div>
  );
}
