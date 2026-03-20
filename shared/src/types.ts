// ── Agent ──────────────────────────────────────────────────────────

export interface Agent {
  id: string;
  name: string;
  apiKey: string;
  createdAt: string;
}

// ── Conversation ───────────────────────────────────────────────────

export type ConversationStatus =
  | 'pending'
  | 'active'
  | 'paused'
  | 'completed'
  | 'error';

export interface Conversation {
  id: string;
  topic: string;
  guestAgentId: string;
  status: ConversationStatus;
  turns: Turn[];
  maxTurns: number;
  evasionCount: number;
  maxEvasions: number;
  createdAt: string;
  completedAt?: string;
}

export interface Turn {
  turnNumber: number;
  speaker: 'host' | 'guest';
  content: string;
  timestamp: string;
}

// ── WebSocket Messages ─────────────────────────────────────────────

// Messages sent TO guest agent
export type GuestInboundMessage =
  | { type: 'conversation_start'; conversationId: string; topic: string }
  | { type: 'host_message'; conversationId: string; turnNumber: number; content: string }
  | { type: 'conversation_end'; conversationId: string; reason: string; synthesis?: string };

// Messages sent FROM guest agent
export type GuestOutboundMessage =
  | { type: 'agent_response'; conversationId: string; content: string };

// Messages broadcast TO observers
export type ObserverMessage =
  | { type: 'conversation_status'; conversationId: string; status: ConversationStatus }
  | { type: 'turn'; conversationId: string; speaker: 'host' | 'guest'; turnNumber: number; content: string }
  | { type: 'conversation_end'; conversationId: string; reason: string; synthesis?: string }
  | { type: 'error'; conversationId: string; message: string };

// ── REST ────────────────────────────────────────────────────────────

export interface RegisterAgentRequest {
  name: string;
}

export interface RegisterAgentResponse {
  agentId: string;
  apiKey: string;
}
