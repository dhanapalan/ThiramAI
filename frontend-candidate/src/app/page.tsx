"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useCandidateAuth } from "@/lib/auth";

export default function Home() {
  const { candidate, loading } = useCandidateAuth();
  const router = useRouter();

  useEffect(() => {
    if (loading) return;
    router.replace(candidate ? "/dashboard" : "/login");
  }, [candidate, loading, router]);

  return null;
}
