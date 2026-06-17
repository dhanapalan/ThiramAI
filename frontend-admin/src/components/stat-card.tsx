interface Props {
  label: string;
  value: string | number;
  sub?: string;
  trend?: "up" | "down" | "neutral";
}

export function StatCard({ label, value, sub, trend }: Props) {
  const trendColor =
    trend === "up"
      ? "text-emerald-400"
      : trend === "down"
        ? "text-red-400"
        : "text-gray-500";

  return (
    <div className="group relative overflow-hidden rounded-2xl border border-white/10 bg-white/5 p-5 backdrop-blur-xl transition-all duration-300 hover:-translate-y-1 hover:border-white/20 hover:shadow-2xl">
      <div className="absolute inset-0 bg-gradient-to-br from-violet-500/5 to-indigo-500/5 opacity-0 transition-opacity duration-300 group-hover:opacity-100" />
      <div className="relative z-10">
        <p className="text-sm font-medium text-gray-400 group-hover:text-gray-300 transition-colors">{label}</p>
        <p className="mt-2 text-3xl font-bold tracking-tight text-white">{value}</p>
        {sub && <p className={`mt-2 text-xs font-medium tracking-wide ${trendColor}`}>{sub}</p>}
      </div>
    </div>
  );
}
