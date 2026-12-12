"use client";

import { AnimatePresence, motion } from "framer-motion";
import { AlertCircle, CalendarClock, CheckCircle2, RefreshCw, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  FacebookIcon,
  InstagramIcon,
  WebsiteWidgetIcon,
  WhatsAppIcon,
} from "@/components/icons/PlatformIcons";

export interface ChannelItem {
  id: string;
  integrationId: string;
  chatbotId: string;
  botName: string;
  platform: string;
  accountName: string;
  accountId?: string;
  connected: boolean;
  status: string;
  lastError?: string | null;
  connectedAt?: string | null;
  config: Record<string, unknown>;
}

export interface ChatbotOption {
  id?: string;
  chatbotId: string;
  name: string;
}

interface ConfigureChannelModalProps {
  isOpen: boolean;
  onClose: () => void;
  channel: ChannelItem | null;
  onReconnect: (channel: ChannelItem) => void;
}

function PlatformIcon({ platform, className }: { platform: string; className?: string }) {
  const normalized = platform.toLowerCase();
  if (normalized.includes("facebook") || normalized.includes("fb")) {
    return <FacebookIcon className={className} />;
  }
  if (normalized.includes("instagram") || normalized.includes("ig")) {
    return <InstagramIcon className={className} />;
  }
  if (normalized.includes("whatsapp")) {
    return <WhatsAppIcon className={className} />;
  }
  return <WebsiteWidgetIcon className={className} />;
}

function getTokenExpiry(config: Record<string, unknown>) {
  const value = config.tokenExpiresAt;
  if (typeof value !== "string") return null;

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;

  return date;
}

const RECONNECTABLE_PLATFORMS = new Set(["facebook", "n8n_facebook", "instagram", "whatsapp"]);

export function ConfigureChannelModal({
  isOpen,
  onClose,
  channel,
  onReconnect,
}: ConfigureChannelModalProps) {
  const { t, i18n } = useTranslation("integrations");

  if (!isOpen || !channel) return null;

  const isConnected = channel.connected && channel.status === "active";
  const tokenExpiry = getTokenExpiry(channel.config);
  const canReconnect = RECONNECTABLE_PLATFORMS.has(channel.platform);
  const dateLocale = i18n.resolvedLanguage || i18n.language;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 p-4 backdrop-blur-md">
        <motion.div
          initial={{ opacity: 0, scale: 0.97, y: 8 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.97, y: 8 }}
          transition={{ duration: 0.2 }}
          className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-border/80 bg-card shadow-2xl"
        >
          <div className="flex items-center justify-between border-b border-border/50 px-5 py-4 sm:px-6">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-border/40 bg-muted/80">
                <PlatformIcon platform={channel.platform} className="size-5 text-primary" />
              </div>
              <div className="min-w-0">
                <h2 className="truncate text-base font-semibold text-foreground">
                  {t("modalTitle", "Integration settings")}
                </h2>
                <p className="truncate text-xs text-muted-foreground">
                  {t("connection.manage", "Review the connection and refresh access when needed.")}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-2 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              aria-label={t("actions.close", "Close")}
            >
              <X className="size-4" />
            </button>
          </div>

          <div className="flex-1 space-y-4 overflow-y-auto p-5 sm:p-6">
            <div className="flex items-center gap-3 rounded-xl border border-border/60 bg-muted/20 p-4">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-border/40 bg-card">
                <PlatformIcon platform={channel.platform} className="size-5 text-primary" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-medium text-muted-foreground">
                  {t("connection.accountLabel", "Connected account")}
                </p>
                <p className="truncate text-sm font-semibold text-foreground">{channel.accountName}</p>
                {channel.connectedAt && (
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    {t("connection.connectedSince", {
                      date: new Date(channel.connectedAt).toLocaleDateString(dateLocale),
                      defaultValue: "Connected since {{date}}",
                    })}
                  </p>
                )}
              </div>
              <span
                className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium ${
                  isConnected
                    ? "border-primary/30 bg-primary/10 text-primary"
                    : "border-destructive/30 bg-destructive/10 text-destructive"
                }`}
              >
                {isConnected ? <CheckCircle2 className="size-3.5" /> : <AlertCircle className="size-3.5" />}
                {isConnected
                  ? t("connection.connected", "Connected")
                  : t("connection.needsAttention", "Connection needs attention")}
              </span>
            </div>

            {canReconnect && (
              <>
                <div className="rounded-xl border border-border/60 bg-card p-4">
                  <div className="flex items-start gap-3">
                    <CalendarClock className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                    <div className="min-w-0 space-y-1">
                      <p className="text-xs font-semibold text-foreground">
                        {t("connection.tokenExpiryLabel", "Authorization expiry")}
                      </p>
                      <p className="text-xs leading-relaxed text-muted-foreground">
                        {!tokenExpiry
                          ? t("connection.tokenExpiryUnknown", "No expiry date was provided. Reconnect if the connection stops working or shows a warning.")
                          : t("connection.tokenExpiryDate", {
                              date: tokenExpiry.toLocaleDateString(dateLocale),
                              defaultValue: "Expected expiry: {{date}}",
                            })}
                      </p>
                      {tokenExpiry && (
                        <p className="text-[11px] leading-relaxed text-muted-foreground">
                          {t("connection.tokenExpiryNote", "Reconnect before this date. Access can be revoked sooner.")}
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                <p className="text-xs leading-relaxed text-muted-foreground">
                  {t("connection.reconnectNote", "Reconnecting refreshes access and restores the required message connection. Choose this same account when asked.")}
                </p>
              </>
            )}
          </div>

          <div className="flex items-center justify-end gap-3 border-t border-border/50 px-5 py-4 sm:px-6">
            <Button variant="outline" size="sm" onClick={onClose}>
              {t("actions.close", "Close")}
            </Button>
            {canReconnect && (
              <Button size="sm" onClick={() => onReconnect(channel)} className="font-semibold">
                <RefreshCw className="mr-2 size-4" />
                {t("actions.reconnect", "Reconnect")}
              </Button>
            )}
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
