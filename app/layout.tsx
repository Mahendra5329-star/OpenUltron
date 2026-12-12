import type { Metadata, Viewport } from "next";
import { Chakra_Petch } from "next/font/google";
import "./globals.css";

const font = Chakra_Petch({ subsets: ["latin"], weight: ["400", "500", "600"] });

export const metadata: Metadata = {
  title: "Ultron",
  description: "Personal voice AI assistant",
  appleWebApp: { capable: true, title: "Ultron", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = {
  themeColor: "#0a0507",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className={font.className}>{children}</body>
    </html>
  );
}
