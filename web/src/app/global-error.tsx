"use client";

import "./globals.css";
import { reportClientError } from "@/lib/client-error";

export default function GlobalError({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  return (
    <html lang="id">
      <body>
        <main className="app-error">
          <p className="eyebrow">TERJADI KESALAHAN</p>
          <h1>Aplikasi tidak dapat dimuat</h1>
          <p>
            Kesalahan pada kerangka aplikasi sudah dicatat di log. Data portofolio
            tidak berubah. Coba muat ulang halaman.
          </p>
          <button
            className="primary-button"
            type="button"
            onClick={() => {
              void reportClientError(error, "global_error_boundary");
              retry();
            }}
          >
            Coba lagi
          </button>
        </main>
      </body>
    </html>
  );
}
