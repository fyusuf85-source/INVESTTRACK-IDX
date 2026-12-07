"use client";

import { FormEvent, useEffect, useState } from "react";
import { MasterSetup } from "@/components/MasterSetup";

type GateState = "loading" | "setup" | "setupBlocked" | "login" | "ready" | "unavailable";
type AuthUser = { id: string; email: string; displayName: string };

export function AuthGate() {
  const [state, setState] = useState<GateState>("loading");
  const [user, setUser] = useState<AuthUser | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function refreshState() {
    try {
      const setupResponse = await fetch("/api/auth/setup-status", {
        cache: "no-store",
        credentials: "include",
      });
      if (!setupResponse.ok) throw new Error("unavailable");
      const setup = (await setupResponse.json()) as { setupRequired: boolean; setupEnabled: boolean };
      if (setup.setupRequired) {
        setState(setup.setupEnabled ? "setup" : "setupBlocked");
        return;
      }

      const sessionResponse = await fetch("/api/auth/me", {
        cache: "no-store",
        credentials: "include",
      });
      if (sessionResponse.status === 401) {
        setState("login");
        return;
      }
      if (!sessionResponse.ok) throw new Error("unavailable");
      const session = (await sessionResponse.json()) as { user: AuthUser };
      setUser(session.user);
      setState("ready");
    } catch {
      setState("unavailable");
    }
  }

  useEffect(() => {
    void refreshState();
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    const formData = new FormData(event.currentTarget);
    const payload = {
      email: String(formData.get("email") ?? ""),
      password: String(formData.get("password") ?? ""),
      ...(state === "setup" ? {
        displayName: String(formData.get("displayName") ?? ""),
        setupToken: String(formData.get("setupToken") ?? ""),
      } : {}),
    };

    try {
      const response = await fetch(state === "setup" ? "/api/auth/setup" : "/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(payload),
      });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) {
        setMessage(result.error ?? "Permintaan belum dapat diproses.");
        return;
      }
      await refreshState();
    } catch {
      setMessage("Tidak dapat terhubung. Coba lagi.");
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    setBusy(true);
    try {
      const response = await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "include",
      });
      if (!response.ok) throw new Error("Logout belum dapat diproses.");
      setUser(null);
      setState("login");
    } catch {
      setMessage("Tidak dapat keluar. Coba lagi.");
    } finally {
      setBusy(false);
    }
  }

  if (state === "loading") {
    return <main className="page-shell"><section className="welcome-card"><p className="eyebrow">INVESTTRACK IDX</p><h1>Menyiapkan ruang investasi Anda</h1><p className="intro">Sebentar, kami sedang memeriksa koneksi akun.</p></section></main>;
  }

  if (state === "unavailable") {
    return <main className="page-shell"><section className="welcome-card" aria-labelledby="page-title"><div className="brand-mark" aria-hidden="true">I</div><p className="eyebrow">INVESTTRACK IDX</p><h1 id="page-title">Belum dapat terhubung.</h1><p className="intro">Ruang investasi belum bisa dibuka. Periksa koneksi database lalu coba lagi.</p><button className="secondary-button" onClick={() => void refreshState()}>Coba lagi</button></section></main>;
  }

  if (state === "setupBlocked") {
    return <main className="page-shell"><section className="welcome-card" aria-labelledby="page-title"><div className="brand-mark" aria-hidden="true">I</div><p className="eyebrow">INVESTTRACK IDX</p><h1 id="page-title">Setup awal belum dibuka.</h1><p className="intro">Atur kunci setup rahasia di konfigurasi aplikasi untuk membuat akun pemilik pertama.</p><button className="secondary-button" onClick={() => void refreshState()}>Coba lagi</button></section></main>;
  }

  if (state === "ready" && user) {
    return <MasterSetup displayName={user.displayName} email={user.email} onLogout={() => void logout()} />;
  }

  const isSetup = state === "setup";
  return (
    <main className="page-shell">
      <section className="welcome-card auth-card" aria-labelledby="page-title">
        <div className="brand-mark" aria-hidden="true">I</div>
        <p className="eyebrow">INVESTTRACK IDX</p>
        <h1 id="page-title">{isSetup ? "Buat akun pemilik." : "Masuk ke ruang investasi."}</h1>
        <p className="intro">{isSetup ? "Akun ini menjadi satu-satunya pemilik data di ruang pribadi Anda." : "Masuk untuk melihat dan mengelola catatan investasi Anda."}</p>
        <form className="auth-form" onSubmit={submit}>
          {isSetup && <label>Nama<input name="displayName" autoComplete="name" maxLength={160} required /></label>}
          {isSetup && <label>Kunci setup<input name="setupToken" type="password" autoComplete="off" required /><span className="field-hint">Gunakan nilai SETUP_TOKEN dari konfigurasi aplikasi.</span></label>}
          <label>Email<input name="email" type="email" autoComplete="username" maxLength={320} required /></label>
          <label>Kata sandi<input name="password" type="password" autoComplete={isSetup ? "new-password" : "current-password"} minLength={isSetup ? 12 : 1} maxLength={128} required />{isSetup && <span className="field-hint">Gunakan minimal 12 karakter.</span>}</label>
          {message && <p className="form-message" role="alert">{message}</p>}
          <button className="primary-button" disabled={busy}>{busy ? "Memproses…" : isSetup ? "Buat akun" : "Masuk"}</button>
        </form>
        <p className="footnote">Data investasi Anda disimpan pada database yang terhubung ke aplikasi.</p>
      </section>
    </main>
  );
}