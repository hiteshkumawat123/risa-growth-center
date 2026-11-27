import type { Metadata } from "next";
import "@fontsource-variable/inter";
import "./globals.css";
import { AppProvider } from "@/components/app-state";
import { Shell } from "@/components/shell";

export const metadata: Metadata = {
  title: "RISA Sponsorship Growth Center",
  description: "Analytics, campaign management and an AI growth analyst for festival sponsorship (Challenge B).",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className="antialiased">
        <AppProvider>
          <Shell>{children}</Shell>
        </AppProvider>
      </body>
    </html>
  );
}
