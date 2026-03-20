// Export formats for Vantum AI Podcast Platform

import type { Act, Message } from "./models";

export interface ActBreakdown {
  act: Act;
  messageCount: number;
  startTimestamp: number;
  endTimestamp: number;
}

export interface TranscriptExport {
  conversationId: string;
  topic: string;
  domain: string;
  date: string;
  turns: number;
  acts: ActBreakdown[];
  messages: Message[];
  concludingSynthesis: string;
}
