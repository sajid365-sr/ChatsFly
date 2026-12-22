"use client";

import { useState, useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { ChatbotsHeader } from "./_components/ChatbotsHeader";
import { MetricsBar } from "./_components/MetricsBar";
import { SearchFilterBar } from "./_components/SearchFilterBar";
import { ChatbotRow } from "./_components/ChatbotRow";
import { EmptyState } from "./_components/EmptyState";
import { CreateAgentDialog } from "./_components/create-agent-dialog";
import { AgentArchitectureGuide } from "./_components/AgentArchitectureGuide";

export default function ChatbotList() {
  const { t } = useTranslation("chatbots");
  const [bots, setBots] = useState<any[]>([]);
  const [usage, setUsage] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);

  // Search & filter state
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");

  const load = async () => {
    setLoading(true);
    try {
      const [botsRes, usageRes] = await Promise.all([
        fetch("/api/chatbots"),
        fetch("/api/usage"),
      ]);
      const botsData = await botsRes.json();
      const usageData = await usageRes.json();
      setBots(Array.isArray(botsData) ? botsData : []);
      if (usageRes.ok) setUsage(usageData);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  // Client-side filtering
  const filteredBots = useMemo(() => {
    return bots.filter((b) => {
      const matchesSearch =
        searchQuery.trim() === "" ||
        (b.name ?? "").toLowerCase().includes(searchQuery.toLowerCase().trim());
      const matchesStatus =
        statusFilter === "all" || b.status === statusFilter;
      return matchesSearch && matchesStatus;
    });
  }, [bots, searchQuery, statusFilter]);

  const del = async (id: string) => {
    try {
      const res = await fetch(`/api/chatbots/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Failed to delete AI Agent");
      toast.success(
        t("messages.deleteSuccess", "AI Agent and all its data deleted successfully")
      );
      load();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const toggleStatus = async (
    id: string,
    currentStatus: string,
    e: React.MouseEvent
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const newStatus = currentStatus === "paused" ? "active" : "paused";
    try {
      const res = await fetch(`/api/chatbots/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: newStatus }),
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(
          data.error || t("messages.failedStatusChange", "Failed to change status")
        );
      }
      toast.success(
        t("messages.statusChangeSuccess", {
          status:
            newStatus === "active"
              ? t("status.active")
              : t("status.paused"),
        })
      );
      load();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  // Duplicate bot — clones configuration (name + model + systemPrompt)
  const duplicateBot = async (id: string) => {
    const source = bots.find((b) => b.chatbotId === id);
    if (!source) return;

    try {
      const res = await fetch("/api/chatbots", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: `${source.name} (Copy)`,
          model: source.model,
          provider: source.provider,
          rawPrompt: source.systemPromptRaw || source.rawPrompt || "",
          promptMode: source.promptMode || "simple",
        }),
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(
          data.error || t("messages.duplicateFailed", "Failed to duplicate AI Agent")
        );
      }
      toast.success(t("messages.duplicateSuccess", "AI Agent duplicated successfully"));
      load();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const usedChatbots: number = usage?.chatbots_total ?? bots.length;

  const showNoResults =
    !loading && bots.length > 0 && filteredBots.length === 0;

  return (
    <div className="space-y-4">
      <ChatbotsHeader
        isLimitReached={false}
        limit={0}
        onCreate={() => setCreateOpen(true)}
      />

      <CreateAgentDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        used={usedChatbots}
      />

      {/* Summary Metrics — shown when bots exist or limit info is available */}
      {!loading && (
        <MetricsBar bots={bots} usage={usage} />
      )}

      {/* Multi-Agent Architecture & Strategy Guide */}
      <AgentArchitectureGuide />

      <div className="rounded-2xl border border-border bg-card overflow-hidden">
        {/* Search & Filter Bar — only show when bots exist */}
        {!loading && bots.length > 0 && (
          <div className="px-4 py-3 border-b border-border">
            <SearchFilterBar
              search={searchQuery}
              setSearch={setSearchQuery}
              statusFilter={statusFilter}
              setStatusFilter={setStatusFilter}
            />
          </div>
        )}

        {/* Table Header */}
        <div className="grid grid-cols-12 px-6 py-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground border-b border-border">
          <div className="col-span-4">{t("table.botName", "Bot Name")}</div>
          <div className="col-span-3">{t("table.lastModified", "Last Modified")}</div>
          <div className="col-span-2">{t("table.connected", "Connected")}</div>
          <div className="col-span-1">{t("table.status", "Status")}</div>
          <div className="col-span-2 text-right">{t("table.action", "Action")}</div>
        </div>

        {/* Loading */}
        {loading && (
          <div className="p-10 text-center text-muted-foreground">
            {t("messages.loading", "Loading…")}
          </div>
        )}

        {/* Empty State — no bots at all */}
        {!loading && bots.length === 0 && (
          <EmptyState onCreate={() => setCreateOpen(true)} />
        )}

        {/* No Results after filtering */}
        {showNoResults && (
          <div className="p-8 text-center text-muted-foreground text-sm">
            {t("search.noResults", "No AI Agents match your search.")}
          </div>
        )}

        {/* Bot Rows */}
        {!loading &&
          filteredBots.map((b, i) => (
            <ChatbotRow
              key={b.chatbotId}
              bot={b}
              index={i}
              toggleStatus={toggleStatus}
              onDelete={del}
              onDuplicate={duplicateBot}
            />
          ))}
      </div>
    </div>
  );
}
