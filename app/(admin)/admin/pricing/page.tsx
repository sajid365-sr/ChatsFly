import { redirect } from "next/navigation";

export default function LegacyAdminPricingPage() {
  redirect("/admin/billing");
}
