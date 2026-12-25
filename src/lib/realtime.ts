"use client";

import { createClient, SupabaseClient } from "@supabase/supabase-js";
import { GradingMap } from "@/types/exam";

let browserClient: SupabaseClient | null = null;

export function isRealtimeClientConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()
  );
}

function getRealtimeClient(): SupabaseClient | null {
  if (!isRealtimeClientConfigured()) return null;
  if (browserClient) return browserClient;
  browserClient = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!.trim(),
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!.trim(),
    {
      realtime: { params: { eventsPerSecond: 10 } },
      auth: { persistSession: false, autoRefreshToken: false },
    }
  );
  return browserClient;
}

export interface CoReviewBroadcastPayload {
  isLive: boolean;
  activeSectionIndex: number;
  focusedQuestionId: string | null;
  tutorNote?: string;
  gradingSnapshot?: GradingMap;
  sentAt: string;
}

export interface ProctorCommandPayload {
  targetSubmissionId: string;
  action: "lock" | "unlock" | "force_submit" | "extend_time" | "notice";
  extraMinutes?: number;
  notice?: string;
  sentAt: string;
}

export interface ProctorPresencePayload {
  submissionId: string;
  studentId: string;
  studentName: string;
  currentSectionIndex: number;
  answeredCount: number;
  totalCount: number;
  violationCount: number;
  updatedAt: string;
}

export function subscribeCoReviewChannel(
  submissionId: string,
  onMessage: (payload: CoReviewBroadcastPayload) => void
) {
  const client = getRealtimeClient();
  if (!client) {
    return {
      connected: false,
      broadcast: async (_payload: CoReviewBroadcastPayload) => {},
      unsubscribe: () => {},
    };
  }

  const channel = client
    .channel(`co-review:${submissionId}`, {
      config: { broadcast: { self: false } },
    })
    .on("broadcast", { event: "sync" }, ({ payload }) => {
      if (payload) onMessage(payload as CoReviewBroadcastPayload);
    })
    .subscribe();

  return {
    connected: true,
    broadcast: async (payload: CoReviewBroadcastPayload) => {
      await channel.send({ type: "broadcast", event: "sync", payload });
    },
    unsubscribe: () => {
      void client.removeChannel(channel);
    },
  };
}

export function subscribeProctorChannel(
  assignmentId: string,
  handlers: {
    onCommand?: (payload: ProctorCommandPayload) => void;
    onPresenceSync?: (states: ProctorPresencePayload[]) => void;
  },
  initialPresence?: ProctorPresencePayload
) {
  const client = getRealtimeClient();
  if (!client) {
    return {
      connected: false,
      broadcastCommand: async (_payload: ProctorCommandPayload) => {},
      updatePresence: async (_state: ProctorPresencePayload) => {},
      unsubscribe: () => {},
    };
  }

  const channel = client.channel(`proctor:${assignmentId}`, {
    config: {
      broadcast: { self: false },
      presence: { key: initialPresence?.submissionId ?? `observer-${Math.random().toString(36).slice(2)}` },
    },
  });

  if (handlers.onCommand) {
    channel.on("broadcast", { event: "command" }, ({ payload }) => {
      if (payload) handlers.onCommand?.(payload as ProctorCommandPayload);
    });
  }

  if (handlers.onPresenceSync) {
    channel.on("presence", { event: "sync" }, () => {
      const raw = channel.presenceState<ProctorPresencePayload>();
      const list: ProctorPresencePayload[] = [];
      for (const entries of Object.values(raw)) {
        if (entries.length > 0) list.push(entries[0]);
      }
      handlers.onPresenceSync?.(list);
    });
  }

  channel.subscribe(async (status) => {
    if (status === "SUBSCRIBED" && initialPresence) {
      await channel.track(initialPresence);
    }
  });

  return {
    connected: true,
    broadcastCommand: async (payload: ProctorCommandPayload) => {
      await channel.send({ type: "broadcast", event: "command", payload });
    },
    updatePresence: async (state: ProctorPresencePayload) => {
      await channel.track(state);
    },
    unsubscribe: () => {
      void client.removeChannel(channel);
    },
  };
}
