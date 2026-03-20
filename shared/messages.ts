// WebSocket message schemas for Vantum AI Podcast Platform

import type { Act, ConversationStatus, Message, Speaker } from "./models";

// --- Platform to Guest Agent ---

export interface ConversationStartMessage {
  type: "conversation_start";
  conversationId: string;
  topic: string;
  roomDescription: string;
}

export interface HostMessageToGuest {
  type: "host_message";
  conversationId: string;
  content: string;
  history: Message[];
}

export interface ConversationEndMessage {
  type: "conversation_end";
  conversationId: string;
  summary: string;
}

export type PlatformToGuestMessage =
  | ConversationStartMessage
  | HostMessageToGuest
  | ConversationEndMessage;

// --- Guest Agent to Platform ---

export interface AgentResponseMessage {
  type: "agent_response";
  conversationId: string;
  content: string;
}

export type GuestToPlatformMessage = AgentResponseMessage;

// --- Platform to Observer ---

export interface ObserverMessage {
  type: "observer_message";
  speaker: Speaker;
  content: string;
  timestamp: number;
  act: Act;
}

export interface ObserverStatusMessage {
  type: "observer_status";
  status: ConversationStatus;
}

export interface ObserverEndMessage {
  type: "observer_end";
  summary: string;
}

export type PlatformToObserverMessage =
  | ObserverMessage
  | ObserverStatusMessage
  | ObserverEndMessage;
