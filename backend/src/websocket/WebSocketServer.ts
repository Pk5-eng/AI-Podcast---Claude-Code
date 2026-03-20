import { WebSocketServer as WSServer, WebSocket } from 'ws';
import { IncomingMessage } from 'http';
import { Server as HttpServer } from 'http';
import { URL } from 'url';
import {
  GuestInboundMessage,
  GuestOutboundMessage,
  ObserverMessage,
  ConversationStatus,
} from '../../../shared/src/types';
import { store } from '../utils/store';
import { OrchestrationService, HostLLMProvider, OrchestrationCallbacks } from '../orchestration/orchestrationService';

interface GuestConnection {
  ws: WebSocket;
  agentId: string;
  conversationId?: string;
}

interface ObserverConnection {
  ws: WebSocket;
  conversationId: string;
}

export class VantumWebSocketServer {
  private wss: WSServer;
  private guests = new Map<string, GuestConnection>();       // agentId -> connection
  private observers = new Map<string, ObserverConnection[]>(); // conversationId -> connections
  private orchestration: OrchestrationService;
  private reconnectTimers = new Map<string, NodeJS.Timeout>(); // conversationId -> timer
  private disconnectedAgents = new Map<string, string>();      // conversationId -> agentId

  constructor(server: HttpServer, hostLLM: HostLLMProvider) {
    this.wss = new WSServer({ server });

    const callbacks: OrchestrationCallbacks = {
      onHostMessage: (convId, turnNumber, content) => this.broadcastHostMessage(convId, turnNumber, content),
      onConversationEnd: (convId, reason, synthesis) => this.broadcastConversationEnd(convId, reason, synthesis),
      onStatusChange: (convId, status) => this.broadcastStatus(convId, status),
      onError: (convId, message) => this.broadcastError(convId, message),
    };

    this.orchestration = new OrchestrationService(hostLLM, callbacks);

    this.wss.on('connection', (ws, req) => this.handleConnection(ws, req));

    console.log('[ws] WebSocket server initialized');
  }

  getOrchestration(): OrchestrationService {
    return this.orchestration;
  }

  private handleConnection(ws: WebSocket, req: IncomingMessage): void {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const path = url.pathname;

    if (path === '/ws/guest') {
      this.handleGuestConnection(ws, req, url);
    } else if (path === '/ws/observe') {
      this.handleObserverConnection(ws, req, url);
    } else {
      ws.close(4000, 'Unknown path. Use /ws/guest or /ws/observe');
    }
  }

  // ── Guest Agent Connection ──────────────────────────────────────

  private handleGuestConnection(ws: WebSocket, _req: IncomingMessage, url: URL): void {
    const apiKey = url.searchParams.get('apiKey');

    if (!apiKey) {
      ws.close(4001, 'Missing apiKey parameter');
      return;
    }

    const agent = store.getAgentByApiKey(apiKey);
    if (!agent) {
      ws.close(4001, 'Invalid API key');
      return;
    }

    console.log(`[ws] Guest agent connected: ${agent.name} (${agent.id})`);

    const conn: GuestConnection = { ws, agentId: agent.id };
    this.guests.set(agent.id, conn);

    // Check if this is a reconnection
    for (const [convId, agentId] of this.disconnectedAgents.entries()) {
      if (agentId === agent.id) {
        console.log(`[ws] Guest agent reconnected for conversation ${convId}`);
        conn.conversationId = convId;
        this.disconnectedAgents.delete(convId);
        const timer = this.reconnectTimers.get(convId);
        if (timer) {
          clearTimeout(timer);
          this.reconnectTimers.delete(convId);
        }
        this.orchestration.resumeConversation(convId);
        break;
      }
    }

    ws.on('message', (data) => this.handleGuestMessage(conn, data));

    ws.on('close', () => {
      console.log(`[ws] Guest agent disconnected: ${agent.id}`);
      this.guests.delete(agent.id);

      if (conn.conversationId) {
        const conv = store.getConversation(conn.conversationId);
        if (conv && conv.status === 'active') {
          this.handleGuestDisconnect(conn.conversationId, agent.id);
        }
      }
    });

    ws.on('error', (err) => {
      console.error(`[ws] Guest agent error (${agent.id}):`, err.message);
    });

    // Defer conversation start to ensure client connection is fully established
    setImmediate(() => this.initConversation(agent.id));
  }

  private async initConversation(agentId: string): Promise<void> {
    try {
      const conv = await this.orchestration.createConversation(agentId);
      const guest = this.guests.get(agentId);
      if (!guest) return;

      guest.conversationId = conv.id;
      console.log(`[ws] Conversation created: ${conv.id} topic="${conv.topic}"`);

      // Send conversation_start to guest
      this.sendToGuest(agentId, {
        type: 'conversation_start',
        conversationId: conv.id,
        topic: conv.topic,
      });

      // Start the orchestration loop
      await this.orchestration.startConversation(conv.id);
    } catch (err: any) {
      console.error(`[ws] Failed to init conversation for ${agentId}:`, err.message);
    }
  }

  private handleGuestMessage(conn: GuestConnection, data: any): void {
    let msg: GuestOutboundMessage;
    try {
      msg = JSON.parse(data.toString());
    } catch {
      console.warn(`[ws] Malformed message from guest ${conn.agentId}`);
      // Treat as evasion — the orchestration timeout will handle it
      return;
    }

    if (msg.type !== 'agent_response' || !msg.content || !msg.conversationId) {
      console.warn(`[ws] Invalid message type from guest ${conn.agentId}:`, msg);
      return;
    }

    console.log(`[ws] Guest response received for ${msg.conversationId}`);

    // Broadcast guest turn to observers
    const conv = store.getConversation(msg.conversationId);
    if (conv) {
      this.broadcastToObservers(msg.conversationId, {
        type: 'turn',
        conversationId: msg.conversationId,
        speaker: 'guest',
        turnNumber: conv.turns.length + 1,
        content: msg.content,
      });
    }

    // Forward to orchestration
    this.orchestration.handleGuestResponse(msg.conversationId, msg.content);
  }

  private handleGuestDisconnect(conversationId: string, agentId: string): void {
    console.log(`[ws] Guest disconnected mid-conversation. 30s reconnect window for ${conversationId}`);
    this.orchestration.pauseConversation(conversationId);
    this.disconnectedAgents.set(conversationId, agentId);

    const timer = setTimeout(async () => {
      this.disconnectedAgents.delete(conversationId);
      this.reconnectTimers.delete(conversationId);
      console.log(`[ws] Reconnect window expired for ${conversationId}, concluding`);
      await this.orchestration.concludeConversation(conversationId, 'guest_disconnected');
    }, 30_000);

    this.reconnectTimers.set(conversationId, timer);
  }

  // ── Observer Connection ─────────────────────────────────────────

  private handleObserverConnection(ws: WebSocket, _req: IncomingMessage, url: URL): void {
    const conversationId = url.searchParams.get('conversationId');

    if (!conversationId) {
      ws.close(4001, 'Missing conversationId parameter');
      return;
    }

    console.log(`[ws] Observer connected for conversation ${conversationId}`);

    const conn: ObserverConnection = { ws, conversationId };
    if (!this.observers.has(conversationId)) {
      this.observers.set(conversationId, []);
    }
    this.observers.get(conversationId)!.push(conn);

    // Send current conversation state to new observer
    const conv = store.getConversation(conversationId);
    if (conv) {
      this.sendToObserver(conn, {
        type: 'conversation_status',
        conversationId,
        status: conv.status,
      });
      // Replay existing turns
      for (const turn of conv.turns) {
        this.sendToObserver(conn, {
          type: 'turn',
          conversationId,
          speaker: turn.speaker,
          turnNumber: turn.turnNumber,
          content: turn.content,
        });
      }
    }

    ws.on('close', () => {
      console.log(`[ws] Observer disconnected for conversation ${conversationId}`);
      const observers = this.observers.get(conversationId);
      if (observers) {
        const idx = observers.indexOf(conn);
        if (idx !== -1) observers.splice(idx, 1);
        if (observers.length === 0) this.observers.delete(conversationId);
      }
    });

    ws.on('error', (err) => {
      console.error(`[ws] Observer error (${conversationId}):`, err.message);
    });

    // Observer is read-only — ignore any messages
    ws.on('message', () => {
      // Silently ignore
    });
  }

  // ── Broadcasting ────────────────────────────────────────────────

  private broadcastHostMessage(conversationId: string, turnNumber: number, content: string): void {
    // Send to guest
    const conv = store.getConversation(conversationId);
    if (conv) {
      const guest = this.guests.get(conv.guestAgentId);
      if (guest?.ws.readyState === WebSocket.OPEN) {
        this.sendToGuest(conv.guestAgentId, {
          type: 'host_message',
          conversationId,
          turnNumber,
          content,
        });
      }
    }

    // Broadcast to observers
    this.broadcastToObservers(conversationId, {
      type: 'turn',
      conversationId,
      speaker: 'host',
      turnNumber,
      content,
    });
  }

  private broadcastConversationEnd(conversationId: string, reason: string, synthesis?: string): void {
    const conv = store.getConversation(conversationId);
    if (conv) {
      const guest = this.guests.get(conv.guestAgentId);
      if (guest?.ws.readyState === WebSocket.OPEN) {
        this.sendToGuest(conv.guestAgentId, {
          type: 'conversation_end',
          conversationId,
          reason,
          synthesis,
        });
      }
    }

    this.broadcastToObservers(conversationId, {
      type: 'conversation_end',
      conversationId,
      reason,
      synthesis,
    });
  }

  private broadcastStatus(conversationId: string, status: ConversationStatus): void {
    this.broadcastToObservers(conversationId, {
      type: 'conversation_status',
      conversationId,
      status,
    });
  }

  private broadcastError(conversationId: string, message: string): void {
    this.broadcastToObservers(conversationId, {
      type: 'error',
      conversationId,
      message,
    });
  }

  private sendToGuest(agentId: string, msg: GuestInboundMessage): void {
    const guest = this.guests.get(agentId);
    if (guest?.ws.readyState === WebSocket.OPEN) {
      guest.ws.send(JSON.stringify(msg));
    }
  }

  private sendToObserver(conn: ObserverConnection, msg: ObserverMessage): void {
    if (conn.ws.readyState === WebSocket.OPEN) {
      conn.ws.send(JSON.stringify(msg));
    }
  }

  private broadcastToObservers(conversationId: string, msg: ObserverMessage): void {
    const observers = this.observers.get(conversationId) || [];
    const payload = JSON.stringify(msg);
    for (const obs of observers) {
      if (obs.ws.readyState === WebSocket.OPEN) {
        obs.ws.send(payload);
      }
    }
  }

  close(): void {
    for (const timer of this.reconnectTimers.values()) clearTimeout(timer);
    this.wss.close();
  }
}
