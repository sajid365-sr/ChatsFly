"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutGrid, History } from "lucide-react";
import { useTranslation } from "react-i18next";

export default function PaymentLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { t } = useTranslation("payment");

  const TABS = [
    { href: "/dashboard/payment", icon: LayoutGrid, label: t("wallet.title") },
    { href: "/dashboard/payment/history", icon: History, label: t("history.walletTitle") },
  ];

  return (
    <div className="flex flex-col gap-6">
      <nav className="flex w-fit items-center gap-2 rounded-2xl border border-border/50 bg-muted/30 p-1">
        {TABS.map((tab) => {
          const isActive = pathname === tab.href;
          const Icon = tab.icon;
          return (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={isActive ? "page" : undefined}
              className={`flex items-center gap-2.5 rounded-xl px-5 py-2.5 text-sm font-bold transition-all ${
                isActive
                  ? "border border-border/50 bg-background text-primary shadow-sm"
                  : "text-muted-foreground hover:bg-background/50 hover:text-foreground"
              }`}
            >
              <span className={`rounded-lg p-1 ${isActive ? "bg-primary/10 text-primary" : "bg-muted"}`}>
                <Icon className="h-4 w-4" />
              </span>
              {tab.label}
            </Link>
          );
        })}
      </nav>
      <div className="w-full animate-in fade-in slide-in-from-bottom-4 duration-500 ease-out">
        {children}
      </div>
    </div>
  );
}
