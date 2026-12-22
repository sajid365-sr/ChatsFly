"use client";

import { useTranslation } from "react-i18next";
import { Package } from "lucide-react";

/**
 * Products page header — title and subtitle.
 */
export function ProductsHeader() {
  const { t } = useTranslation("products");

  return (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-foreground">
          <Package className="h-6 w-6 text-primary" />
          {t("title")}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">{t("subtitle")}</p>
      </div>

    </div>
  );
}
