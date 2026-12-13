"use client";

import { useEffect, useState, useCallback, useMemo } from "react";
import { useAuth } from "@clerk/nextjs";

import { useActiveChatbotId } from "@/hooks/use-live-widget";
import { pickInboxChatbot } from "@/lib/domain/inbox-chatbot";

// Sub-hooks
import { useInboxUrlSync } from "./useInboxUrlSync";
import { useInboxData } from "./useInboxData";
import { useInboxSessionFilters, type InboxFilterSession, type StatusCounts } from "./useInboxSessionFilters";
import { useInboxActions } from "./useInboxActions";
import type { LeadStatus } from "./lead-status-badge";
import type { InboxIntegrationStatus, InboxMessage, InboxSession } from "./inbox-types";

// ── Return type ───────────────────────────────────────────────────────────────
export interface UseInboxStateReturn {
  // State
  sessions: InboxSession[];
  integrationStatus: InboxIntegrationStatus | null;
  selectedSession: string | null;
  messages: InboxMessage[];
  loadingSessions: boolean;
  loadingMessages: boolean;
  filter: string;
  platforms: string[];
  searchQuery: string;
  selectedSessionIds: string[];
  isSendingMessage: boolean;
  chatbotId: string | null;
  mobileView: "list" | "chat" | "crm";
  currentUserId: string | null;
  assigneeFilter: string;
  dateFrom: string;
  dateTo: string;
  inboxMembers: Array<{ userId: string; name: string; email: string; role: string }>;

  // Derived
  statusCounts: StatusCounts;
  filteredSessions: InboxFilterSession[];
  activeSessionData: InboxFilterSession | null;
  activeStatusTab: string;

  // Setters
  setFilter: (f: string) => void;
  setSearchQuery: (q: string) => void;
  setMobileView: (v: "list" | "chat" | "crm") => void;
  setAssigneeFilter: (filter: string) => void;
  setDateFrom: (value: string) => void;
  setDateTo: (value: string) => void;

  // Handlers
  handleStatusTabChange: (tab: string) => void;
  handleSelectSession: (id: string) => void;
  fetchSessions: (silent?: boolean) => Promise<void>;
  deleteSession: (sessionId: string) => void;
  deleteSelectedSessions: () => void;
  toggleSessionStatus: (sessionId: string, currentStatus: boolean) => Promise<void>;
  setSessionDone: (sessionId: string, isDone: boolean) => Promise<void>;
  toggleArchiveSession: (sessionId: string, currentIsArchived: boolean) => Promise<void>;
  toggleBlockAiSession: (sessionId: string, currentBlocked: boolean) => Promise<void>;
  snoozeSession: (sessionId: string, until: string) => Promise<void>;
  unsnoozeSession: (sessionId: string) => Promise<void>;
  assignSession: (sessionId: string, userId: string | null, userName?: string) => Promise<void>;
  archiveSelectedSessions: (archive: boolean) => Promise<void>;
  updateLeadStatus: (sessionId: string, status: LeadStatus) => Promise<void>;
  sendHumanMessage: (content: string, mediaUrl?: string, mediaType?: 'image' | 'audio', replyToMessageId?: string, replyToSnippet?: string) => Promise<void>;
  formatShortDate: (date: string) => string;
  downloadSession: () => void;
  messagesEndRef: React.RefObject<HTMLDivElement | null>;
  setSelectedSessionIds: React.Dispatch<React.SetStateAction<string[]>>;
}

/**
 * Slim orchestrator hook that composes focused sub-hooks:
 * - `useInboxUrlSync` — URL ↔ tab state sync
 * - `useInboxData` — session/message fetching & polling
 * - `useInboxSessionFilters` — derived filter computations
 * - `useInboxActions` — mutation handlers (CRUD, bulk, messaging)
 */
export function useInboxState(): UseInboxStateReturn {
  const { userId } = useAuth();
  const currentUserId = userId ?? null;
  // ── Core State ──────────────────────────────────────────────────────────────
  const [sessions, setSessions] = useState<InboxSession[]>([]);
  const [integrationStatus, setIntegrationStatus] = useState<InboxIntegrationStatus | null>(null);
  const [selectedSession, setSelectedSession] = useState<string | null>(null);
  const [messages, setMessages] = useState<InboxMessage[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [filter, setFilter] = useState("All");
  const [platforms, setPlatforms] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResponse, setSearchResponse] = useState<{
    query: string;
    results: InboxFilterSession[];
  } | null>(null);
  const [assigneeFilter, setAssigneeFilter] = useState("everyone");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [inboxMembers, setInboxMembers] = useState<Array<{
    userId: string;
    name: string;
    email: string;
    role: string;
  }>>([]);
  const [selectedSessionIds, setSelectedSessionIds] = useState<string[]>([]);
  const [isSendingMessage, setIsSendingMessage] = useState(false);
  const [chatbotId, setChatbotId] = useState<string | null>(null);
  const [mobileView, setMobileView] = useState<"list" | "chat" | "crm">("list");

  // ── Load initial chatbot ────────────────────────────────────────────────────
  // ⚠️ Which agent this inbox shows must match the agent named in the dashboard
  // header (`useActiveChatbotId`), not simply the newest one. `/api/chatbots`
  // orders by `createdAt: desc`, so `bots[0]` is the newest chatbot — a test bot
  // created five minutes ago would silently take over the inbox while the header
  // still said "Trendirect", and the merchant would conclude their live chat had
  // disappeared.
  const activeChatbotId = useActiveChatbotId();

  useEffect(() => {
    async function loadChatbots() {
      try {
        const res = await fetch("/api/chatbots");
        const bots = await res.json();
        if (Array.isArray(bots) && bots.length > 0) {
          // The inbox names no agent in its URL, so the choice is a rule, not a
          // lookup — see `pickInboxChatbot` for why "most sessions" beats "newest".
          const preferred = pickInboxChatbot(bots, activeChatbotId);
          if (preferred) {
            setChatbotId(preferred.id);
          } else {
            setLoadingSessions(false);
          }
        } else {
          setLoadingSessions(false);
        }
      } catch {
        setLoadingSessions(false);
      }
    }
    loadChatbots();
  }, [activeChatbotId]);

  // ── Sub-hook: URL Tab Sync ──────────────────────────────────────────────────
  const { activeStatusTab, handleStatusTabChange } = useInboxUrlSync();

  // ── Full-text search backend integration ─────────────────────────────────
  useEffect(() => {
    const query = searchQuery.trim();
    if (!chatbotId || query.length < 2) return;

    let isMounted = true;
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/chatbots/${chatbotId}/sessions/search?q=${encodeURIComponent(query)}`
        );
        if (!res.ok) return;
        const data = await res.json();
        if (isMounted) setSearchResponse({ query, results: data.results ?? [] });
      } catch (err) {
        console.error("[FullTextSearch]", err);
      }
    }, 300);

    return () => {
      isMounted = false;
      clearTimeout(timer);
    };
  }, [chatbotId, searchQuery]);

  useEffect(() => {
    if (!chatbotId) return;
    let isMounted = true;
    fetch(`/api/chatbots/${chatbotId}/members`)
      .then((response) => response.ok ? response.json() : { members: [] })
      .then((data) => {
        if (isMounted) setInboxMembers(data.members ?? []);
      })
      .catch((error) => console.error("[INBOX_MEMBERS]", error));
    return () => { isMounted = false; };
  }, [chatbotId]);

  // ── Sub-hook: Derived Filters ───────────────────────────────────────────────
  const searchResults =
    searchResponse?.query === searchQuery.trim() ? searchResponse.results : null;
  const { statusCounts, filteredSessions } = useInboxSessionFilters({
    sessions,
    searchResults,
    filter,
    activeStatusTab,
    searchQuery,
    currentUserId,
    assigneeFilter,
    dateFrom,
    dateTo,
  });
  const activeSessionId = filteredSessions.some(
    (session) => session.sessionId === selectedSession
  )
    ? selectedSession
    : filteredSessions[0]?.sessionId ?? null;
  const activeSessionData = useMemo(
    () =>
      activeSessionId
        ? sessions.find((session) => session.sessionId === activeSessionId) ??
          searchResults?.find((session) => session.sessionId === activeSessionId) ??
          null
        : null,
    [activeSessionId, searchResults, sessions]
  );

  // ── Sub-hook: Data Fetching & Polling ───────────────────────────────────────
  const { fetchSessions, messagesEndRef } = useInboxData({
    chatbotId,
    selectedSession: activeSessionId,
    messages,
    setSessions,
    setMessages,
    setIntegrationStatus,
    setPlatforms,
    setLoadingSessions,
    setLoadingMessages,
  });

  // ── Sub-hook: Mutation Actions ──────────────────────────────────────────────
  const {
    deleteSession,
    deleteSelectedSessions,
    toggleSessionStatus,
    setSessionDone,
    toggleArchiveSession,
    toggleBlockAiSession,
    archiveSelectedSessions,
    snoozeSession,
    unsnoozeSession,
    assignSession,
    updateLeadStatus,
    sendHumanMessage,
    formatShortDate,
    downloadSession,
  } = useInboxActions({
    chatbotId,
    selectedSession: activeSessionId,
    selectedSessionIds,
    messages: activeSessionId ? messages : [],
    setSessions,
    setMessages,
    setSelectedSession,
    setSelectedSessionIds,
    setIsSendingMessage,
    fetchSessions,
  });

  // ── Mobile session selection handler ────────────────────────────────────────
  const handleSelectSession = useCallback((id: string) => {
    setSelectedSession(id);
    setMobileView("chat");
  }, []);

  return {
    // State
    sessions,
    integrationStatus,
    selectedSession: activeSessionId,
    messages: activeSessionId ? messages : [],
    loadingSessions,
    loadingMessages,
    filter,
    platforms,
    searchQuery,
    selectedSessionIds,
    isSendingMessage,
    chatbotId,
    mobileView,
    currentUserId,
    assigneeFilter,
    dateFrom,
    dateTo,
    inboxMembers,

    // Derived
    statusCounts,
    filteredSessions,
    activeSessionData,
    activeStatusTab,

    // Setters
    setFilter,
    setSearchQuery,
    setMobileView,
    setAssigneeFilter,
    setDateFrom,
    setDateTo,

    // Handlers
    handleStatusTabChange,
    handleSelectSession,
    fetchSessions,
    deleteSession,
    deleteSelectedSessions,
    toggleSessionStatus,
    setSessionDone,
    toggleArchiveSession,
    toggleBlockAiSession,
    archiveSelectedSessions,
    snoozeSession,
    unsnoozeSession,
    assignSession,
    updateLeadStatus,
    sendHumanMessage,
    formatShortDate,
    downloadSession,
    messagesEndRef,
    setSelectedSessionIds,
  };
}
