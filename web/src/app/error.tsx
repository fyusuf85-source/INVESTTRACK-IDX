"use client";

import { useEffect } from "react";
import { reportClientError } from "@/lib/client-error";

export default function ErrorPage({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  useEffect(() => {
    void reportClientError(error, "app_error_boundary");
  }, [error]);

  const message =
    error instanceof Error && error.message
      ? error.message
      : "Kesalahan tidak diketahui.";

  return (
    <main className="app-error">
      <p className="eyebrow">TERJADI KESALAHAN</p>
      <h1>Aplikasi gagal menampilkan halaman ini</h1>
      <p>
        Data portofolio Anda tidak berubah. Detail kesalahan sudah dicatat di log
        aplikasi. Coba muat ulang halaman; jika tetap gagal, periksa log tersebut.
      </p>
      <p className="error-detail">{message}</p>
      <button className="primary-button" type="button" onClick={() => retry()}>
        Coba lagi
      </button>
    </main>
  );
}
