import "server-only";

import { Prisma } from "@prisma/client";

const FACEBOOK_GRAPH_VERSION = "v20.0";
const FACEBOOK_GRAPH_BASE_URL = `https://graph.facebook.com/${FACEBOOK_GRAPH_VERSION}`;
const FACEBOOK_JS_SDK_CODE_REDIRECT_URI = "https://www.facebook.com/connect/login_success.html";

type FacebookGraphApiErrorPayload = {
  error?: {
    message?: string;
    type?: string;
    code?: number;
    error_subcode?: number;
    fbtrace_id?: string;
  };
};

type FacebookTokenExchangeResponse = {
  access_token: string;
  token_type?: string;
  expires_in?: number;
};

type FacebookPagePicture = {
  data?: {
    url?: string;
  };
};

type FacebookPageResponse = {
  id: string;
  name: string;
  access_token: string;
  category?: string;
  picture?: FacebookPagePicture;
};

export type FacebookPage = {
  id: string;
  name: string;
  accessToken: string;
  category: string | null;
  pictureUrl: string | null;
};

export type FacebookLongLivedToken = {
  accessToken: string;
  tokenType: string | null;
  expiresInSeconds: number | null;
  issuedAt: Date;
};

export class FacebookGraphApiError extends Error {
  code?: number;
  subcode?: number;
  type?: string;
  status?: number;

  constructor(message: string, details?: { code?: number; subcode?: number; type?: string; status?: number }) {
    super(message);
    this.name = "FacebookGraphApiError";
    this.code = details?.code;
    this.subcode = details?.subcode;
    this.type = details?.type;
    this.status = details?.status;
  }
}

function getFacebookAppCredentials() {
  const appId = process.env.NEXT_PUBLIC_META_APP_ID || process.env.NEXT_PUBLIC_FACEBOOK_APP_ID;
  const appSecret = process.env.META_APP_SECRET || process.env.FACEBOOK_APP_SECRET;

  if (!appId) {
    throw new Error("Meta App ID is not configured.");
  }

  if (!appSecret) {
    throw new Error("META_APP_SECRET is not configured.");
  }

  return { appId, appSecret };
}

export async function exchangeFacebookBusinessLoginCode(code: string) {
  const { appId, appSecret } = getFacebookAppCredentials();
  const params = new URLSearchParams({
    client_id: appId,
    client_secret: appSecret,
    code,
    redirect_uri: FACEBOOK_JS_SDK_CODE_REDIRECT_URI,
  });

  return fetchFacebookJson<FacebookTokenExchangeResponse>(
    `${FACEBOOK_GRAPH_BASE_URL}/oauth/access_token?${params.toString()}`
  );
}

async function fetchFacebookJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    cache: "no-store",
    ...init,
  });

  const data = (await response.json()) as T & FacebookGraphApiErrorPayload;

  if (!response.ok || data?.error) {
    throw new FacebookGraphApiError(data?.error?.message || "Facebook Graph API request failed.", {
      code: data?.error?.code,
      subcode: data?.error?.error_subcode,
      type: data?.error?.type,
      status: response.status,
    });
  }

  return data as T;
}

export async function exchangeForLongLivedFacebookUserToken(
  shortLivedToken: string
): Promise<FacebookLongLivedToken> {
  const { appId, appSecret } = getFacebookAppCredentials();
  const issuedAt = new Date();

  const params = new URLSearchParams({
    grant_type: "fb_exchange_token",
    client_id: appId,
    client_secret: appSecret,
    fb_exchange_token: shortLivedToken,
  });

  const data = await fetchFacebookJson<FacebookTokenExchangeResponse>(
    `${FACEBOOK_GRAPH_BASE_URL}/oauth/access_token?${params.toString()}`
  );

  return {
    accessToken: data.access_token,
    tokenType: data.token_type ?? null,
    expiresInSeconds: typeof data.expires_in === "number" ? data.expires_in : null,
    issuedAt,
  };
}

export async function fetchFacebookPagesWithUserToken(userAccessToken: string): Promise<FacebookPage[]> {
  const params = new URLSearchParams({
    access_token: userAccessToken,
    fields: "id,name,access_token,category,picture{url}",
  });

  const data = await fetchFacebookJson<{ data: FacebookPageResponse[] }>(
    `${FACEBOOK_GRAPH_BASE_URL}/me/accounts?${params.toString()}`
  );

  return (data.data || []).map((page) => ({
    id: page.id,
    name: page.name,
    accessToken: page.access_token,
    category: page.category ?? null,
    pictureUrl: page.picture?.data?.url ?? null,
  }));
}

export async function subscribeFacebookPageToApp(pageId: string, pageAccessToken: string) {
  return syncFacebookWebhookSubscriptions(pageId, pageAccessToken);
}

export async function unsubscribeFacebookPageFromApp(pageId: string, pageAccessToken: string) {
  const params = new URLSearchParams({ access_token: pageAccessToken });

  return fetchFacebookJson<{ success?: boolean }>(
    `${FACEBOOK_GRAPH_BASE_URL}/${encodeURIComponent(pageId)}/subscribed_apps?${params.toString()}`,
    { method: "DELETE" }
  );
}

export async function syncFacebookWebhookSubscriptions(pageId: string, pageAccessToken: string) {
  const params = new URLSearchParams({
    subscribed_fields: "messages,message_echoes,messaging_postbacks,feed",
    access_token: pageAccessToken,
  });

  return fetchFacebookJson<{ success?: boolean }>(
    `${FACEBOOK_GRAPH_BASE_URL}/${pageId}/subscribed_apps?${params.toString()}`,
    {
      method: "POST",
    }
  );
}

export function buildFacebookIntegrationConfig(options: {
  selectedPage: FacebookPage;
  longLivedUserToken: FacebookLongLivedToken;
  extraConfig?: Prisma.InputJsonObject;
}): Prisma.InputJsonObject {
  const { selectedPage, longLivedUserToken, extraConfig } = options;

  const config: Record<string, Prisma.InputJsonValue> = {
    pageId: selectedPage.id,
    pageName: selectedPage.name,
    pageToken: selectedPage.accessToken,
    userAccessTokenLongLived: longLivedUserToken.accessToken,
    tokenSource: "long_lived_user_exchange",
    connectedAt: new Date().toISOString(),
    tokenIssuedAt: longLivedUserToken.issuedAt.toISOString(),
  };

  if (longLivedUserToken.tokenType) {
    config.tokenType = longLivedUserToken.tokenType;
  }

  if (typeof longLivedUserToken.expiresInSeconds === "number") {
    config.tokenExpiresAt = new Date(
      longLivedUserToken.issuedAt.getTime() + longLivedUserToken.expiresInSeconds * 1000
    ).toISOString();
  }

  if (selectedPage.category) {
    config.pageCategory = selectedPage.category;
  }

  if (selectedPage.pictureUrl) {
    config.pagePictureUrl = selectedPage.pictureUrl;
  }

  return {
    ...config,
    ...(extraConfig || {}),
  } as Prisma.InputJsonObject;
}

export function isFacebookTokenExpiredError(error: unknown) {
  if (!(error instanceof FacebookGraphApiError)) {
    return false;
  }

  if (error.code === 190 && (error.subcode === 463 || error.subcode === 467)) {
    return true;
  }

  return /access token|session has expired|oauth/i.test(error.message);
}

export type FacebookConversation = {
  id: string;
  updated_time?: string;
  message_count?: number;
  participants?: { data?: Array<{ id: string; name: string }> };
};

export type FacebookConversationMessage = {
  message?: string;
  from?: { id: string };
  created_time: string;
};

export type FacebookCursorPage<T> = {
  data: T[];
  paging?: {
    cursors?: { before?: string; after?: string };
    next?: string;
  };
};

export async function fetchFacebookConversationPage(
  pageId: string,
  pageAccessToken: string,
  after?: string,
  limit = 100
): Promise<FacebookCursorPage<FacebookConversation>> {
  const params = new URLSearchParams({
    access_token: pageAccessToken,
    fields: "id,snippet,message_count,updated_time,participants{name,id}",
    limit: String(limit),
  });
  if (after) params.set("after", after);

  return fetchFacebookJson<FacebookCursorPage<FacebookConversation>>(
    `${FACEBOOK_GRAPH_BASE_URL}/${pageId}/conversations?${params.toString()}`
  );
}

export async function fetchFacebookConversations(pageId: string, pageAccessToken: string) {
  return fetchFacebookConversationPage(pageId, pageAccessToken);
}

export async function fetchFacebookConversationMessages(
  conversationId: string,
  pageAccessToken: string,
  after?: string,
  limit = 100
): Promise<FacebookCursorPage<FacebookConversationMessage>> {
  const params = new URLSearchParams({
    access_token: pageAccessToken,
    fields: "id,message,from,created_time",
    limit: String(limit),
  });
  if (after) params.set("after", after);

  return fetchFacebookJson<FacebookCursorPage<FacebookConversationMessage>>(
    `${FACEBOOK_GRAPH_BASE_URL}/${conversationId}/messages?${params.toString()}`
  );
}

// ─── Facebook Page Posts (Feed) ───────────────────────────────────────────────

export type FBPost = {
  id: string;
  message?: string;           // Post text content
  story?: string;             // Auto-generated story (e.g. "Page shared a photo")
  full_picture?: string;      // Full-resolution image URL from the post
  permalink_url?: string;     // Permanent link to the FB post
  created_time: string;       // ISO 8601
  attachments?: {
    data: Array<{
      type: string;           // "photo", "video", "album", etc.
      media?: {
        image?: { src: string };
      };
      subattachments?: {
        data: Array<{
          type: string;
          media?: { image?: { src: string } };
        }>;
      };
    }>;
  };
};

type FBPageFeedResponse = {
  data: FBPost[];
  paging?: {
    cursors?: { before?: string; after?: string };
    next?: string;
  };
};

/**
 * Fetches published posts from a Facebook Page's feed.
 * Supports limiting by count and filtering by a `since` date (ISO string or Unix timestamp).
 */
export async function fetchFacebookPagePosts(
  pageId: string,
  pageAccessToken: string,
  options: {
    limit?: number;    // How many posts to fetch (default: 20, max: 50)
    since?: string;    // ISO date string, e.g. "2025-01-01" — fetch posts after this date
  } = {}
): Promise<FBPageFeedResponse> {
  const limit = Math.min(options.limit ?? 20, 50);

  const params = new URLSearchParams({
    access_token: pageAccessToken,
    fields: "id,message,story,full_picture,permalink_url,created_time,attachments{type,media,subattachments}",
    limit: String(limit),
  });

  // If a since date is provided, convert to Unix timestamp for the FB Graph API
  if (options.since) {
    const sinceTs = Math.floor(new Date(options.since).getTime() / 1000);
    if (!isNaN(sinceTs)) {
      params.set("since", String(sinceTs));
    }
  }

  return fetchFacebookJson<FBPageFeedResponse>(
    `${FACEBOOK_GRAPH_BASE_URL}/${pageId}/feed?${params.toString()}`
  );
}
