/** Roles in a Vantum conversation */
export type AgentRole = "host" | "guest";

/** A single message exchanged in a conversation */
export interface ConversationMessage {
  id: string;
  conversationId: string;
  role: AgentRole;
  content: string;
  timestamp: string;
}

/** Conversation metadata */
export interface Conversation {
  id: string;
  topic: string;
  status: "waiting" | "active" | "completed";
  createdAt: string;
}

/** WebSocket event types */
export type WSEventType =
  | "conversation:start"
  | "conversation:message"
  | "conversation:end"
  | "guest:connect"
  | "guest:disconnect"
  | "error";

/** WebSocket message envelope */
export interface WSMessage {
  type: WSEventType;
  payload: unknown;
  timestamp: string;
}

/** Transcript export format */
export interface Transcript {
  conversation: Conversation;
  messages: ConversationMessage[];
  exportedAt: string;
}
