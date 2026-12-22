import i18n from "i18next";
import { initReactI18next } from "react-i18next";

// Load locales namespaces
import enAnalytics from "../../public/locales/en/analytics.json";
import bnAnalytics from "../../public/locales/bn/analytics.json";
import enChatbots from "../../public/locales/en/chatbots.json";
import bnChatbots from "../../public/locales/bn/chatbots.json";
import enCommon from "../../public/locales/en/common.json";
import bnCommon from "../../public/locales/bn/common.json";
import enCouriers from "../../public/locales/en/couriers.json";
import bnCouriers from "../../public/locales/bn/couriers.json";
import enHome from "../../public/locales/en/home.json";
import bnHome from "../../public/locales/bn/home.json";
import enPricing from "../../public/locales/en/pricing.json";
import bnPricing from "../../public/locales/bn/pricing.json";
import enOverview from "../../public/locales/en/overview.json";
import bnOverview from "../../public/locales/bn/overview.json";
import enPayment from "../../public/locales/en/payment.json";
import bnPayment from "../../public/locales/bn/payment.json";
import enLiveInbox from "../../public/locales/en/live-inbox.json";
import bnLiveInbox from "../../public/locales/bn/live-inbox.json";
import enKnowledgeBase from "../../public/locales/en/knowledge-base.json";
import bnKnowledgeBase from "../../public/locales/bn/knowledge-base.json";
import enSettings from "../../public/locales/en/settings.json";
import bnSettings from "../../public/locales/bn/settings.json";
import enProducts from "../../public/locales/en/products.json";
import bnProducts from "../../public/locales/bn/products.json";
import enTutorial from "../../public/locales/en/tutorial.json";
import bnTutorial from "../../public/locales/bn/tutorial.json";
import enAdmin from "../../public/locales/en/admin.json";
import bnAdmin from "../../public/locales/bn/admin.json";
import enFeedback from "../../public/locales/en/feedback.json";
import bnFeedback from "../../public/locales/bn/feedback.json";
// `integrations` was already loaded by `ConfigureChannelModal`, and the locale
// files have existed all along — but the namespace was never registered here,
// so every `t()` call in that modal silently fell through to its English
// default and the Bangla translation was never seen.
import enIntegrations from "../../public/locales/en/integrations.json";
import bnIntegrations from "../../public/locales/bn/integrations.json";
import enAutomations from "../../public/locales/en/automations.json";
import bnAutomations from "../../public/locales/bn/automations.json";
// The AI gateway answers a failed call with a stable `code`
// (`quota_exceeded`, `rate_limited`, …) instead of an English sentence, so the
// wording a merchant reads lives here rather than on the server — the same
// sentence has to exist in both languages, and only the client knows which one
// the merchant is reading.
import enAiErrors from "../../public/locales/en/ai-errors.json";
import bnAiErrors from "../../public/locales/bn/ai-errors.json";
import enObservability from "../../public/locales/en/observability.json";
import bnObservability from "../../public/locales/bn/observability.json";
import enProductPage from "../../public/locales/en/product-page.json";
import bnProductPage from "../../public/locales/bn/product-page.json";
import enBusinessData from "../../public/locales/en/business-data.json";
import bnBusinessData from "../../public/locales/bn/business-data.json";
import enDiscounts from "../../public/locales/en/discounts.json";
import bnDiscounts from "../../public/locales/bn/discounts.json";
import enAuth from "../../public/locales/en/auth.json";
import bnAuth from "../../public/locales/bn/auth.json";
import enWorkspaceSetup from "../../public/locales/en/workspace-setup.json";
import bnWorkspaceSetup from "../../public/locales/bn/workspace-setup.json";
import enWalletUsage from "../../public/locales/en/wallet-usage.json";
import bnWalletUsage from "../../public/locales/bn/wallet-usage.json";

const resources = {
  en: {
    chatbots: enChatbots,
    payment: enPayment,
    analytics: enAnalytics,
    common: enCommon,
    couriers: enCouriers,
    home: enHome,
    pricing: enPricing,
    overview: enOverview,
    tutorial: enTutorial,
    settings: enSettings,
    "live-inbox": enLiveInbox,
    liveInbox: enLiveInbox,
    "knowledge-base": enKnowledgeBase,
    knowledgeBase: enKnowledgeBase,
    products: enProducts,
    admin: enAdmin,
    feedback: enFeedback,
    integrations: enIntegrations,
    automations: enAutomations,
    "ai-errors": enAiErrors,
    aiErrors: enAiErrors,
    observability: enObservability,
    "product-page": enProductPage,
    productPage: enProductPage,
    "business-data": enBusinessData,
    discounts: enDiscounts,
    auth: enAuth,
    "workspace-setup": enWorkspaceSetup,
    "wallet-usage": enWalletUsage,
  },
  bn: {
    chatbots: bnChatbots,
    payment: bnPayment,
    analytics: bnAnalytics,
    common: bnCommon,
    couriers: bnCouriers,
    home: bnHome,
    pricing: bnPricing,
    overview: bnOverview,
    tutorial: bnTutorial,
    settings: bnSettings,
    "live-inbox": bnLiveInbox,
    liveInbox: bnLiveInbox,
    "knowledge-base": bnKnowledgeBase,
    knowledgeBase: bnKnowledgeBase,
    products: bnProducts,
    admin: bnAdmin,
    feedback: bnFeedback,
    integrations: bnIntegrations,
    automations: bnAutomations,
    "ai-errors": bnAiErrors,
    aiErrors: bnAiErrors,
    observability: bnObservability,
    "product-page": bnProductPage,
    productPage: bnProductPage,
    "business-data": bnBusinessData,
    discounts: bnDiscounts,
    auth: bnAuth,
    "workspace-setup": bnWorkspaceSetup,
    "wallet-usage": bnWalletUsage,
  },
};

// Determine initial language based on region
function getInitialLanguage(): string {
  if (typeof document === "undefined") return "bn"; // SSR default

  // Check saved preference
  const saved = localStorage.getItem("chatsfly_lang");
  
  // Read region from cookie
  const regionMatch = document.cookie.match(/(?:^|;\s*)chatsfly_region=([^;]*)/);
  const region = regionMatch?.[1] || "bd";
  
  if (region === "global") {
    // Global region → always English, ignore saved preference
    return "en";
  }

  // BD region → use saved preference, or default to Bangla
  return saved || "bn";
}

i18n
  .use(initReactI18next)
  .init({
    resources,
    lng: getInitialLanguage(),
    fallbackLng: "en",
    defaultNS: "common",
    fallbackNS: ["common"],
    interpolation: {
      escapeValue: false,
    },
  });

export default i18n;
