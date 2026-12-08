import type { Metadata } from "next";
import "./globals.css";
import { Toaster } from "@/components/ui/sonner";
import { AuthProvider } from "@/context/AuthContext"; // Make sure the path is correct

export const metadata: Metadata = {
  title: "Smart Attendance",
  description: "Lecture attendance tools for teachers and students.",
  robots: { index: false, follow: false },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="dark">
      <body className="antialiased">
        <a href="#main-content" className="skip-link">Skip to main content</a>
        <AuthProvider>
          {/* Global Navigation */}

          {/* Page Content */}
          <main className="min-h-screen">{children}</main>

          {/* Notifications + Helpers */}
          <Toaster />
        </AuthProvider>
      </body>
    </html>
  );
}
