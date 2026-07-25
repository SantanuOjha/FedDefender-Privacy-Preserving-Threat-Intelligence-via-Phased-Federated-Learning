import { ShieldCheck } from "lucide-react";

import { Dashboard } from "@/components/dashboard/Dashboard";

export default function Home() {
  return (
    <main className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6">
      <header className="mb-6 flex items-center gap-3">
        <div className="bg-teal-500/10 text-teal-400 rounded-xl p-2.5">
          <ShieldCheck className="size-6" />
        </div>
        <div>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
            FedDefender
          </h1>
          <p className="text-muted-foreground text-sm">
            Privacy-preserving threat intelligence · federated NIDS control plane
          </p>
        </div>
      </header>
      <Dashboard />
    </main>
  );
}
