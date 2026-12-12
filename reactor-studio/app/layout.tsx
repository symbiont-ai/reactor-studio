import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Reactor Studio",
  description: "Build a water-test prototype and verify it in a virtual engineering lab.",
  icons: {
    icon: "/reactor-mark.svg",
    shortcut: "/reactor-mark.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="antialiased">{children}</body>
    </html>
  );
}
