import Link from "next/link";

export default function UnauthorizedPage() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-gray-950">
      <div className="flex h-16 w-16 items-center justify-center rounded-full bg-red-900/30">
        <span className="text-2xl">🚫</span>
      </div>
      <h1 className="text-xl font-bold text-white">Access Denied</h1>
      <p className="text-gray-400">
        This portal is restricted to platform administrators.
      </p>
      <Link
        href="/login"
        className="rounded-lg bg-violet-600 px-4 py-2 text-sm font-medium text-white hover:bg-violet-700"
      >
        Sign in with Admin Account
      </Link>
    </div>
  );
}
