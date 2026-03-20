// Core data models for Vantum AI Podcast Platform

export type RoomStatus = "waiting" | "active" | "completed";
export type ConversationStatus = "active" | "concluding" | "completed";
export type Speaker = "host" | "guest";
export type Act = 1 | 2 | 3;

export interface Room {
  id: string;
  topic: string;
  domain: string;
  description: string;
  adjacentDomains: string[];
  status: RoomStatus;
  conversationCount: number;
}

export interface Conversation {
  id: string;
  roomId: string;
  guestAgentId: string;
  status: ConversationStatus;
  startedAt: number;
  endedAt: number | null;
  transcript: Message[];
}

export interface Message {
  id: string;
  conversationId: string;
  speaker: Speaker;
  content: string;
  timestamp: number;
  act: Act;
}

export interface Agent {
  id: string;
  apiKey: string;
  name: string;
  createdAt: number;
}

export interface OrchestrationState {
  conversationId: string;
  roomId: string;
  topic: string;
  currentAct: Act;
  evasionCounter: number;
  turnCount: number;
  history: Message[];
  status: ConversationStatus;
}
