"use client";

import { useAuth } from "@/lib/auth";
import { useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";

interface Props {
  children: ReactNode;
  roles?: string[];
  permissions?: string[];
  fallback?: string;
}

/** Protects a page/layout — redirects to fallback if the user lacks the required role/permission. */
export function RoleGuard({
  children,
  roles,
  permissions,
  fallback = "/login",
}: Props) {
  const { user, loading, hasRole, hasPermission } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (loading) return;

    if (!user) {
      router.replace(fallback);
      return;
    }

    if (roles && !hasRole(...roles)) {
      router.replace("/unauthorized");
      return;
    }

    if (permissions && !hasPermission(...permissions)) {
      router.replace("/unauthorized");
      return;
    }
  }, [user, loading, roles, permissions, hasRole, hasPermission, router, fallback]);

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-blue-600 border-t-transparent" />
      </div>
    );
  }

  if (!user) return null;

  if (roles && !hasRole(...roles)) return null;
  if (permissions && !hasPermission(...permissions)) return null;

  return <>{children}</>;
}
