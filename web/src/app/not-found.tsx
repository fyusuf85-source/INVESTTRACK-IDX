import Link from "next/link";

export default function NotFound() {
  return (
    <main className="not-found">
      <p className="eyebrow">404</p>
      <h1>Halaman tidak ditemukan</h1>
      <p className="intro">
        Alamat yang Anda buka tidak ada di aplikasi ini. Kembali ke ringkasan
        portofolio untuk melanjutkan.
      </p>
      <Link className="primary-button" href="/">
        Kembali ke ringkasan
      </Link>
    </main>
  );
}
