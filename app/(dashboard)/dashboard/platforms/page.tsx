"use client";

import { useState, useEffect, useCallback } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { motion } from "framer-motion";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { AlertTriangle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

import { type ChannelItem, type ChatbotOption } from "@/components/integrations/ConfigureChannelModal";
import { WebsiteWidgetModal } from "@/components/integrations/WebsiteWidgetModal";
import { useFacebookIntegration } from "@/hooks/integrations/useFacebookIntegration";
import { useInstagramIntegration } from "@/hooks/integrations/useInstagramIntegration";
import { useWhatsAppIntegration } from "@/hooks/integrations/useWhatsAppIntegration";
import {
  useWebsiteIntegration,
  type ConnectPlatformPayload,
  type ConnectPlatformResult,
} from "@/hooks/integrations/useWebsiteIntegration";

import { FacebookSDK } from "./_components/FacebookSDK";
import { PlatformsHeader, type ExtraPlatformOption } from "./_components/PlatformsHeader";

/**
 * Platforms that have a connect flow of their own — OAuth for Meta, a form for
 * WhatsApp, an embed code for the website widget. Everything else an admin
 * activates goes through the generic connect route, so these must stay out of
 * the "More Channels" list or one platform would appear twice.
 */
const DEDICATED_PLATFORMS = new Set([
  "facebook",
  "n8n_facebook",
  "instagram",
  "whatsapp",
  "website",
]);
import { BotFilterDropdown } from "./_components/BotFilterDropdown";
import { SearchBar } from "./_components/SearchBar";
import { ChannelGrid } from "./_components/ChannelGrid";
import { PlatformsModals } from "./_components/PlatformsModals";

export default function GlobalPlatformsPage() {
  const { t } = useTranslation("integrations");
  const router = useRouter();
  const searchParams = useSearchParams();

  // ── Environment variables ──────────────────────────────────────────────────
  const metaAppId =
    process.env.NEXT_PUBLIC_META_APP_ID || process.env.NEXT_PUBLIC_FACEBOOK_APP_ID || "";
  const facebookAppId = process.env.NEXT_PUBLIC_FACEBOOK_APP_ID || metaAppId;
  const facebookLoginConfigId =
    process.env.NEXT_PUBLIC_FACEBOOK_LOGIN_FOR_BUSINESS_CONFIG_ID || "";
  const instagramLoginConfigId =
    process.env.NEXT_PUBLIC_INSTAGRAM_LOGIN_FOR_BUSINESS_CONFIG_ID || "";
  const whatsappConfigId = process.env.NEXT_PUBLIC_WHATSAPP_EMBEDDED_SIGNUP_CONFIG_ID || "";

  // ── Core state ─────────────────────────────────────────────────────────────
  const [chatbots, setChatbots] = useState<ChatbotOption[]>([]);
  const [integrations, setIntegrations] = useState<ChannelItem[]>([]);
  const [selectedBotFilter, setSelectedBotFilter] = useState<string>("");
  const [isBotFilterOpen, setIsBotFilterOpen] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(true);

  // Configure Channel Modal state
  const [configuringChannel, setConfiguringChannel] = useState<ChannelItem | null>(null);
  const [isConfigModalOpen, setIsConfigModalOpen] = useState<boolean>(false);
  const [channelToRemove, setChannelToRemove] = useState<ChannelItem | null>(null);
  const [removingChannel, setRemovingChannel] = useState(false);
  const [whatsappReconnectBotId, setWhatsappReconnectBotId] = useState<string | null>(null);

  // Connect New Channel dropdown state
  const [isConnectDropdownOpen, setIsConnectDropdownOpen] = useState<boolean>(false);

  // The user must first pick which AI Agent a new channel should be attached to.
  const [connectBotId, setConnectBotId] = useState<string>("");

  /** Generic platforms offered in "Connect New Channel" for the chosen agent. */
  const [extraPlatforms, setExtraPlatforms] = useState<ExtraPlatformOption[]>([]);

  // ── Which agent's channels are on screen ──────────────────────────────────
  // A deep link (`?botId=…`, from the Setup checklist) names the
  // agent the viewer came here to connect. It is derived during render rather
  // than copied into state, so the link still works when this page is already
  // mounted and only the query string changes.
  const requestedBotId = searchParams?.get("botId") ?? "";
  const deepLinkedBotId =
    requestedBotId && chatbots.some((bot) => bot.chatbotId === requestedBotId)
      ? requestedBotId
      : "";

  // Precedence: the viewer's own pick, then the deep link, then any agent at all.
  const activeBotFilter =
    selectedBotFilter || deepLinkedBotId || chatbots[0]?.chatbotId || "";

  // Picking an agent here is the viewer's own decision, so the deep link is
  // dropped — otherwise a refresh would snap the selection back to it.
  const handleSelectBotFilter = (chatbotId: string) => {
    setSelectedBotFilter(chatbotId);
    if (requestedBotId) router.replace("/dashboard/platforms");
  };

  // ── Load Integrations & Chatbots ──────────────────────────────────────────
  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/integrations");
      const data = await res.json();
      if (res.ok) {
        // The active agent is no longer chosen here — it is derived from the
        // viewer's pick, the `?botId=` deep link, or the first agent, so this
        // callback stays free of selection state and of re-render churn.
        setChatbots(data.chatbots || []);
        setIntegrations(data.integrations || []);
      }
    } catch {
      toast.error("Failed to load channel integrations.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const id = setTimeout(() => void loadData(), 0);
    return () => clearTimeout(id);
  }, [loadData]);

  // ── Generic connect (Website widget, Telegram, Slack, Custom API, …) ───────
  // One route serves every platform without a dedicated OAuth flow. It answers
  // with the integration row, so a 4xx has to become a throw here — otherwise a
  // failed connect would be reported to the merchant as a success.
  //
  // The row is returned rather than just awaited: the Website widget builds its
  // embed code from the `integrationId` the server minted, and that value only
  // exists in this response. Dropping it here is what left the merchant with a
  // script tag pointing at a URL nothing served.
  const connectGenericPlatform = useCallback(
    async (platform: string, config: Record<string, unknown> = {}) => {
      const res = await fetch(
        `/api/chatbots/${connectBotId}/integrations/${platform}/connect`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ config }),
        }
      );
      if (!res.ok) throw new Error(`Failed to connect ${platform}`);

      const integration = await res.json().catch(() => null);
      await loadData();
      return integration as ConnectPlatformResult;
    },
    [connectBotId, loadData]
  );

  const connectWebsite = useCallback(
    (payload: ConnectPlatformPayload) =>
      connectGenericPlatform(payload.platform, payload.config),
    [connectGenericPlatform]
  );

  const website = useWebsiteIntegration(loadData, connectWebsite);

  // Platforms the admin has switched on for the chosen agent, minus the ones
  // with a dedicated flow and minus the ones already connected — those are
  // cards in the grid below, not candidates for "Connect New Channel".
  useEffect(() => {
    if (!isConnectDropdownOpen || !connectBotId) return;
    let cancelled = false;

    void (async () => {
      try {
        const res = await fetch(`/api/chatbots/${connectBotId}/integrations`);
        const data = await res.json();
        if (cancelled || !Array.isArray(data)) return;

        setExtraPlatforms(
          data.filter(
            (item: { platform: string; connected?: boolean; coming_soon?: boolean }) =>
              !item.coming_soon &&
              !item.connected &&
              !DEDICATED_PLATFORMS.has(item.platform)
          )
        );
      } catch {
        // Leave the list empty. The dedicated channels still work, and no
        // "More Channels" section beats a wrong one.
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isConnectDropdownOpen, connectBotId]);

  // ── Meta OAuth hooks (bound to the chosen connectBotId) ────────────────────
  const {
    fbPages,
    isFbModalOpen,
    setIsFbModalOpen,
    loadingPages,
    selectedPageId,
    setSelectedPageId,
    handleFacebookConnect,
    connectFacebookPage,
    setActiveFbPlatform,
    canUseFacebookSdk,
  } = useFacebookIntegration(connectBotId, facebookLoginConfigId, loadData);

  const {
    instagramAccounts,
    instagramPagesWithoutIg,
    instagramManagedPageCount,
    selectedInstagramAccountId,
    setSelectedInstagramAccountId,
    isInstagramModalOpen,
    setIsInstagramModalOpen,
    loadingInstagramAccounts,
    handleInstagramConnect,
    handleInstagramOAuthConnect,
    handleInstagramFacebookConnect,
    connectInstagramAccount,
  } = useInstagramIntegration(
    connectBotId,
    instagramLoginConfigId,
    canUseFacebookSdk,
    loadData
  );

  const {
    isWaModalOpen,
    setIsWaModalOpen,
    waLoading,
    waForm,
    setWaForm,
    connectWhatsApp,
    startWhatsAppEmbeddedSignup,
  } = useWhatsAppIntegration(connectBotId, metaAppId, whatsappConfigId, canUseFacebookSdk, loadData);

  // ── Channel connect handler ────────────────────────────────────────────────
  // Every platform enters here, whether it has a flow of its own or goes
  // straight through the generic connect route.
  const startChannelConnect = (platform: string) => {
    if (!connectBotId) {
      toast.error(t("selectAgentFirst", "Please select an AI Agent to attach this channel to."));
      return;
    }
    setWhatsappReconnectBotId(null);
    setIsConnectDropdownOpen(false);

    if (platform === "facebook") {
      setActiveFbPlatform("facebook");
      handleFacebookConnect("facebook");
      return;
    }
    if (platform === "instagram") {
      handleInstagramConnect();
      return;
    }
    if (platform === "whatsapp") {
      setIsWaModalOpen(true);
      return;
    }
    if (platform === "website") {
      void website.handleConnect();
      return;
    }

    // Anything an admin activated that has no dedicated flow: no OAuth, just
    // upsert the integration row.
    void (async () => {
      try {
        await connectGenericPlatform(platform);
        toast.success(t("connectSuccess", "Channel connected successfully"));
      } catch {
        toast.error(t("connectFailed", "Failed to connect the channel. Please try again."));
      }
    })();
  };

  const handleReconnectChannel = (channel: ChannelItem) => {
    setIsConfigModalOpen(false);

    if (channel.platform === "facebook" || channel.platform === "n8n_facebook") {
      handleFacebookConnect(channel.platform, channel.chatbotId);
      return;
    }

    if (channel.platform === "instagram") {
      if (channel.config.connectionSource === "instagram_login") {
        handleInstagramOAuthConnect(channel.chatbotId);
      } else {
        handleInstagramFacebookConnect(channel.chatbotId);
      }
      return;
    }

    if (channel.platform === "whatsapp") {
      setWhatsappReconnectBotId(channel.chatbotId);
      setIsWaModalOpen(true);
    }
  };

  useEffect(() => {
    const instagramStatus = searchParams.get("instagram");
    const instagramError = searchParams.get("instagram_error");
    if (!instagramStatus && !instagramError) return;

    if (instagramStatus === "connected") {
      toast.success(t("instagramConnected", "Instagram account connected successfully."));
    } else if (instagramError) {
      toast.error(instagramError);
    }

    const nextParams = new URLSearchParams(searchParams.toString());
    nextParams.delete("instagram");
    nextParams.delete("instagram_error");
    const query = nextParams.toString();
    router.replace(query ? `/dashboard/platforms?${query}` : "/dashboard/platforms", { scroll: false });
  }, [router, searchParams, t]);

  // ── Remove Channel ────────────────────────────────────────────────────────
  const handleRemoveChannel = (channelItem: ChannelItem) => {
    setChannelToRemove(channelItem);
  };

  const confirmRemoveChannel = async () => {
    if (!channelToRemove || removingChannel) return;
    setRemovingChannel(true);
    try {
      const response = await fetch(`/api/integrations/${channelToRemove.integrationId}`, {
        method: "DELETE",
      });
      const result = (await response.json()) as {
        success?: boolean;
        cleanupWarning?: boolean;
      };
      if (!response.ok || !result.success) throw new Error("Failed to remove integration");
      setIntegrations((prev) =>
        prev.filter(
          (item) =>
            item.integrationId !== channelToRemove.integrationId &&
            item.id !== channelToRemove.id
        )
      );
      if (result.cleanupWarning) {
        toast.warning(t("removeConfirm.cleanupWarning"));
      } else {
        toast.success(t("removeConfirm.success", { name: channelToRemove.accountName }));
      }
      setChannelToRemove(null);
    } catch {
      await loadData();
      toast.error(t("removeConfirm.error"));
    } finally {
      setRemovingChannel(false);
    }
  };

  // Keep failed channels visible so merchants can open settings and reconnect.
  const filteredIntegrations = integrations.filter((item) => {
    if (!item.connected && item.status !== "error") return false;
    const matchesBot = item.chatbotId === activeBotFilter;
    const matchesSearch =
      searchQuery.trim() === "" ||
      item.accountName.toLowerCase().includes(searchQuery.toLowerCase()) ||
      item.platform.toLowerCase().includes(searchQuery.toLowerCase()) ||
      item.botName.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesBot && matchesSearch;
  });

  const selectedBotName = chatbots.find((b) => b.chatbotId === activeBotFilter)?.name || "";

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className="space-y-6 pb-12 max-w-7xl mx-auto"
    >
      {/* Facebook JS SDK */}
      <FacebookSDK facebookAppId={facebookAppId} metaAppId={metaAppId} />

      {/* Top Header + Connect New Channel dropdown */}
      <PlatformsHeader
        chatbots={chatbots}
        selectedBotFilter={activeBotFilter}
        isConnectDropdownOpen={isConnectDropdownOpen}
        connectBotId={connectBotId}
        extraPlatforms={extraPlatforms}
        onToggleConnectDropdown={() => setIsConnectDropdownOpen((prev) => !prev)}
        onCloseConnectDropdown={() => setIsConnectDropdownOpen(false)}
        onSetConnectBotId={setConnectBotId}
        onStartChannelConnect={startChannelConnect}
      />

      {/* Toolbar: Filter by Bot + Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <BotFilterDropdown
          chatbots={chatbots}
          selectedBotFilter={activeBotFilter}
          isBotFilterOpen={isBotFilterOpen}
          selectedBotName={selectedBotName}
          onToggle={() => setIsBotFilterOpen((prev) => !prev)}
          onSelect={handleSelectBotFilter}
          onClose={() => setIsBotFilterOpen(false)}
        />
        <SearchBar value={searchQuery} onChange={setSearchQuery} />
      </div>

      {/* Connected Channel Cards Grid */}
      <ChannelGrid
        loading={loading}
        filteredIntegrations={filteredIntegrations}
        searchQuery={searchQuery}
        onConfigure={(item) => {
          // A website channel has no webhook to verify and no permissions to
          // toggle — its one setting *is* the snippet. So "Configure" shows the
          // embed code, which is also how a merchant who has lost the tag gets
          // it back without being told to connect the channel a second time.
          // If the stored key is unusable the call returns false and the
          // generic modal handles it, rather than nothing happening at all.
          if (item.platform === "website" && website.showEmbedCode(item.integrationId)) {
            return;
          }

          setConfiguringChannel(item);
          setIsConfigModalOpen(true);
        }}
        onRemove={handleRemoveChannel}
      />

      {/* All Integration Modals */}
      <PlatformsModals
        configure={{
          isOpen: isConfigModalOpen,
          onClose: () => setIsConfigModalOpen(false),
          channel: configuringChannel,
          onReconnect: handleReconnectChannel,
        }}
        facebook={{
          open: isFbModalOpen,
          onOpenChange: (open) => {
            setIsFbModalOpen(open);
            if (!open) setSelectedPageId(null);
          },
          loadingPages,
          fbPages,
          selectedPageId,
          onSelectPage: setSelectedPageId,
          onConnect: connectFacebookPage,
        }}
        whatsapp={{
          open: isWaModalOpen,
          onOpenChange: (open) => {
            setIsWaModalOpen(open);
            if (!open) setWhatsappReconnectBotId(null);
          },
          loading: waLoading,
          embeddedAvailable: Boolean(metaAppId && whatsappConfigId),
          form: waForm,
          onFormChange: setWaForm,
          onEmbeddedConnect: () => startWhatsAppEmbeddedSignup(whatsappReconnectBotId ?? undefined),
          onManualConnect: () => connectWhatsApp(whatsappReconnectBotId ?? undefined),
        }}
        instagram={{
          open: isInstagramModalOpen,
          onOpenChange: (open) => {
            setIsInstagramModalOpen(open);
            if (!open) setSelectedInstagramAccountId(null);
          },
          loadingAccounts: loadingInstagramAccounts,
          accounts: instagramAccounts,
          pagesWithoutInstagram: instagramPagesWithoutIg,
          managedPageCount: instagramManagedPageCount,
          selectedAccountId: selectedInstagramAccountId,
          onSelectAccount: setSelectedInstagramAccountId,
          onConnect: connectInstagramAccount,
          onInstagramLoginConnect: handleInstagramOAuthConnect,
          onFacebookConnect: handleInstagramFacebookConnect,
        }}
      />

      {/* Website widget embed code — this flow used to exist only on the retired
          per-chatbot integrations page, which is why Channels now owns it. */}
      <WebsiteWidgetModal
        open={website.isModalOpen}
        onOpenChange={website.setIsModalOpen}
        embedCode={website.embedCode}
        onCopy={website.copyToClipboard}
      />

      <Dialog
        open={channelToRemove !== null}
        onOpenChange={(open) => {
          if (!open && !removingChannel) setChannelToRemove(null);
        }}
      >
        <DialogContent showCloseButton={!removingChannel} className="max-w-md gap-0 overflow-hidden p-0">
          <DialogHeader className="gap-3 p-6 pb-5">
            <div className="flex size-11 items-center justify-center rounded-2xl bg-destructive/10 text-destructive">
              <AlertTriangle className="size-5" />
            </div>
            <DialogTitle className="text-lg font-semibold">
              {t("removeConfirm.title")}
            </DialogTitle>
            <DialogDescription className="leading-relaxed">
              {t("removeConfirm.description", {
                name: channelToRemove?.accountName ?? "",
              })}
            </DialogDescription>
            <p className="text-sm leading-relaxed text-muted-foreground">
              {t("removeConfirm.historyRetained")}
            </p>
            {channelToRemove?.platform === "website" && (
              <p className="text-sm leading-relaxed text-muted-foreground">
                {t("removeConfirm.websiteNotice")}
              </p>
            )}
            {["facebook", "n8n_facebook", "instagram", "whatsapp"].includes(channelToRemove?.platform ?? "") && (
              <p className="text-sm leading-relaxed text-muted-foreground">
                {t("removeConfirm.metaAuthorizationNotice")}
              </p>
            )}
          </DialogHeader>
          <DialogFooter className="mx-0 mb-0 px-6 py-5">
            <Button
              type="button"
              variant="outline"
              disabled={removingChannel}
              onClick={() => setChannelToRemove(null)}
            >
              {t("removeConfirm.cancel")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={removingChannel}
              onClick={() => void confirmRemoveChannel()}
            >
              {removingChannel && <Loader2 className="mr-2 size-4 animate-spin" />}
              {removingChannel
                ? t("removeConfirm.removing")
                : t("removeConfirm.confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </motion.div>
  );
}
