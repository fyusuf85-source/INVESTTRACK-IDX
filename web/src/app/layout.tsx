import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "InvestTrack IDX",
  description: "Pencatatan dan pemantauan investasi saham BEI.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="id">
      <body>{children}</body>
    </html>
  );
}
