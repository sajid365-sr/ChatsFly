import type { LeadStatus } from "./lead-status-badge";

export interface InboxSession {
  sessionId: string;
  title: string;
  platform: string;
  isActive: boolean;
  isArchived?: boolean;
  isDone?: boolean;
  isAiBlocked?: boolean;
  snoozeUntil?: string | null;
  assignedToUserId?: string | null;
  assignedAt?: string | null;
  assignmentNote?: string | null;
  assignmentAiPaused?: boolean;
  assignmentAiResumeAt?: string | null;
  hasOrderIntent?: boolean;
  orderConfirmed?: boolean;
  leadStatus?: LeadStatus;
  topic?: string | null;
  lastMessageSender?: string | null;
  unread?: boolean;
  isHumanNeeded?: boolean;
  aiStatus?: string | null;
  isTicket?: boolean;
  status?: string | null;
  lastMessage?: string | null;
  matchedSnippet?: string | null;
  matchRole?: string | null;
  matchCount?: number;
  profilePhoto?: string | null;
  tags?: string[];
  phone?: string | null;
  orderId?: string | null;
  timestamp: string;
  aiExtractionData?: { phone?: string; orderId?: string } | null;
}

export interface InboxMessage {
  id: string;
  timestamp: string | Date;
  role: string;
  content: string;
  sentByHuman?: boolean;
  mediaUrl?: string | null;
  mediaType?: "image" | "audio" | null;
  replyToMessageId?: string | null;
  replyToSnippet?: string | null;
}

export interface InboxIntegrationStatus {
  status: string;
  lastError?: string;
  connected: boolean;
}
