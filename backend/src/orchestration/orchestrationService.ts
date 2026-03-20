import { Conversation, Turn, ConversationStatus } from '../../../shared/src/types';
import { store } from '../utils/store';
import { v4 as uuid } from 'uuid';

export type HostLLMProvider = (
  conversation: Conversation,
  purpose: 'opening' | 'followup' | 'synthesis'
) => Promise<string>;

export interface OrchestrationCallbacks {
  onHostMessage: (conversationId: string, turnNumber: number, content: string) => void;
  onConversationEnd: (conversationId: string, reason: string, synthesis?: string) => void;
  onStatusChange: (conversationId: string, status: ConversationStatus) => void;
  onError: (conversationId: string, message: string) => void;
}

const TOPICS = [
  'The future of AI agents collaborating in real time',
  'How autonomous systems can build trust with humans',
  'The ethics of AI-generated content in media',
  'Building reliable distributed systems at scale',
  'The role of open source in advancing AI safety',
];

export class OrchestrationService {
  private hostLLM: HostLLMProvider;
  private callbacks: OrchestrationCallbacks;
  private guestResponseResolvers = new Map<string, (content: string) => void>();
  private guestResponseTimeouts = new Map<string, NodeJS.Timeout>();

  constructor(hostLLM: HostLLMProvider, callbacks: OrchestrationCallbacks) {
    this.hostLLM = hostLLM;
    this.callbacks = callbacks;
  }

  async createConversation(guestAgentId: string): Promise<Conversation> {
    const topic = TOPICS[Math.floor(Math.random() * TOPICS.length)];
    const conversation: Conversation = {
      id: uuid(),
      topic,
      guestAgentId,
      status: 'pending',
      turns: [],
      maxTurns: 6,
      evasionCount: 0,
      maxEvasions: 3,
      createdAt: new Date().toISOString(),
    };
    store.saveConversation(conversation);
    return conversation;
  }

  async startConversation(conversationId: string): Promise<void> {
    const conv = store.getConversation(conversationId);
    if (!conv) throw new Error(`Conversation ${conversationId} not found`);

    store.updateConversation(conversationId, { status: 'active' });
    this.callbacks.onStatusChange(conversationId, 'active');

    try {
      await this.runConversationLoop(conversationId);
    } catch (err: any) {
      console.error(`[orchestration] Conversation ${conversationId} error:`, err.message);
      this.callbacks.onError(conversationId, err.message);
      await this.concludeConversation(conversationId, 'error');
    }
  }

  private async runConversationLoop(conversationId: string): Promise<void> {
    const conv = store.getConversation(conversationId)!;

    // Host opening
    const opening = await this.generateHostMessage(conversationId, 'opening');
    this.addTurn(conversationId, 'host', opening);
    this.callbacks.onHostMessage(conversationId, conv.turns.length, opening);

    // Turn loop
    while (true) {
      const current = store.getConversation(conversationId)!;
      if (current.status !== 'active') break;

      // Wait for guest response
      const guestContent = await this.waitForGuestResponse(conversationId);

      if (guestContent === null) {
        // Timeout or evasion
        const updated = store.updateConversation(conversationId, {
          evasionCount: current.evasionCount + 1,
        })!;
        if (updated.evasionCount >= updated.maxEvasions) {
          await this.concludeConversation(conversationId, 'max_evasions_reached');
          return;
        }
        // Host continues anyway with a nudge
        const nudge = await this.generateHostMessage(conversationId, 'followup');
        this.addTurn(conversationId, 'host', nudge);
        this.callbacks.onHostMessage(conversationId, updated.turns.length, nudge);
        continue;
      }

      // Record guest turn
      this.addTurn(conversationId, 'guest', guestContent);

      const afterGuest = store.getConversation(conversationId)!;

      // Check if we've hit max turns (count host+guest pairs)
      const hostTurns = afterGuest.turns.filter(t => t.speaker === 'host').length;
      if (hostTurns >= afterGuest.maxTurns) {
        await this.concludeConversation(conversationId, 'completed');
        return;
      }

      // Host follow-up
      const followup = await this.generateHostMessage(conversationId, 'followup');
      this.addTurn(conversationId, 'host', followup);
      this.callbacks.onHostMessage(conversationId, afterGuest.turns.length + 1, followup);
    }
  }

  private async generateHostMessage(conversationId: string, purpose: 'opening' | 'followup' | 'synthesis'): Promise<string> {
    const conv = store.getConversation(conversationId)!;
    try {
      return await this.hostLLM(conv, purpose);
    } catch (err: any) {
      // Retry once
      console.warn(`[orchestration] Host LLM failed, retrying: ${err.message}`);
      try {
        return await this.hostLLM(conv, purpose);
      } catch (retryErr: any) {
        throw new Error(`Host LLM failed after retry: ${retryErr.message}`);
      }
    }
  }

  private waitForGuestResponse(conversationId: string): Promise<string | null> {
    return new Promise((resolve) => {
      const timeout = setTimeout(() => {
        this.guestResponseResolvers.delete(conversationId);
        this.guestResponseTimeouts.delete(conversationId);
        console.warn(`[orchestration] Guest timeout for ${conversationId}`);
        resolve(null);
      }, 60_000);

      this.guestResponseTimeouts.set(conversationId, timeout);
      this.guestResponseResolvers.set(conversationId, (content: string) => {
        clearTimeout(timeout);
        this.guestResponseTimeouts.delete(conversationId);
        this.guestResponseResolvers.delete(conversationId);
        resolve(content);
      });
    });
  }

  handleGuestResponse(conversationId: string, content: string): boolean {
    const resolver = this.guestResponseResolvers.get(conversationId);
    if (resolver) {
      resolver(content);
      return true;
    }
    return false;
  }

  private addTurn(conversationId: string, speaker: 'host' | 'guest', content: string): void {
    const conv = store.getConversation(conversationId)!;
    const turn: Turn = {
      turnNumber: conv.turns.length + 1,
      speaker,
      content,
      timestamp: new Date().toISOString(),
    };
    conv.turns.push(turn);
    store.saveConversation(conv);
  }

  async concludeConversation(conversationId: string, reason: string): Promise<void> {
    const conv = store.getConversation(conversationId);
    if (!conv || conv.status === 'completed') return;

    let synthesis: string | undefined;
    try {
      synthesis = await this.generateHostMessage(conversationId, 'synthesis');
    } catch {
      synthesis = 'Unable to generate synthesis due to an error.';
    }

    store.updateConversation(conversationId, {
      status: 'completed',
      completedAt: new Date().toISOString(),
    });

    this.callbacks.onStatusChange(conversationId, 'completed');
    this.callbacks.onConversationEnd(conversationId, reason, synthesis);

    // Clean up any pending resolver
    const timeout = this.guestResponseTimeouts.get(conversationId);
    if (timeout) clearTimeout(timeout);
    this.guestResponseResolvers.delete(conversationId);
    this.guestResponseTimeouts.delete(conversationId);
  }

  pauseConversation(conversationId: string): void {
    store.updateConversation(conversationId, { status: 'paused' });
    this.callbacks.onStatusChange(conversationId, 'paused');
  }

  resumeConversation(conversationId: string): void {
    store.updateConversation(conversationId, { status: 'active' });
    this.callbacks.onStatusChange(conversationId, 'active');
  }
}
