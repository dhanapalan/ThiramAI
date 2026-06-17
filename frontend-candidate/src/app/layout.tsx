import "./globals.css";
import { CandidateAuthProvider } from "@/lib/auth";

export const metadata = { title: "ThiramAI — Candidate Portal" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <CandidateAuthProvider>{children}</CandidateAuthProvider>
      </body>
    </html>
  );
}
