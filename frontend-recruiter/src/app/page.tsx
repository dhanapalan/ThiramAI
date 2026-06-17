"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";

/** Root page — redirect to the role-appropriate dashboard. */
export default function Home() {
  const { user, loading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (loading) return;

    if (!user) {
      router.replace("/login");
      return;
    }

    // Priority-based redirect
    if (user.roles.includes("admin"))     return router.replace("/admin");
    if (user.roles.includes("cxo"))       return router.replace("/recruiter/reports");
    if (user.roles.includes("manager"))   return router.replace("/recruiter/jobs");
    if (user.roles.includes("recruiter")) return router.replace("/recruiter/jobs");
    if (user.roles.includes("hr"))        return router.replace("/recruiter/jobs");
    if (user.roles.includes("engineer"))  return router.replace("/engineer/interviews");
    if (user.roles.includes("support"))   return router.replace("/recruiter/jobs");
    if (user.roles.includes("auditor"))   return router.replace("/recruiter/jobs");
    if (user.roles.includes("agency"))               return router.replace("/agency/jobs");
    if (user.roles.includes("external_interviewer"))  return router.replace("/external/interviews");
    if (user.roles.includes("bgv_partner"))           return router.replace("/bgv/requests");

    router.replace("/login");
  }, [user, loading, router]);

  return (
    <div className="flex h-screen items-center justify-center">
      <div className="h-8 w-8 animate-spin rounded-full border-4 border-blue-600 border-t-transparent" />
    </div>
  );
}
