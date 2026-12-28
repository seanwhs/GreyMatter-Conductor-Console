import type { Metadata } from "next";
import { ClerkProvider } from "@clerk/nextjs";
import { isClerkConfigured } from "@/lib/auth";
import { ThemeProvider } from "next-themes";
import "./globals.css";

export const metadata: Metadata = {
  title: "Greymatter Conductor Console",
  description:
    "Human-controlled AI company governance: sentences, gates, queue, memory, capacity, handover, audit.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const app = (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
          {children}
        </ThemeProvider>
  );
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="min-h-screen antialiased">
        {isClerkConfigured() ? <ClerkProvider>{app}</ClerkProvider> : app}
      </body>
    </html>
  );
}
