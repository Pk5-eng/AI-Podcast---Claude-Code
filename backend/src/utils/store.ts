import { Agent, Conversation } from '../../../shared/src/types';

/**
 * In-memory store. Replace with Redis/DB in production.
 */
class Store {
  private agents = new Map<string, Agent>();
  private agentsByKey = new Map<string, Agent>();
  private conversations = new Map<string, Conversation>();

  // ── Agents ────────────────────────────────────────────────────────

  saveAgent(agent: Agent): void {
    this.agents.set(agent.id, agent);
    this.agentsByKey.set(agent.apiKey, agent);
  }

  getAgent(id: string): Agent | undefined {
    return this.agents.get(id);
  }

  getAgentByApiKey(apiKey: string): Agent | undefined {
    return this.agentsByKey.get(apiKey);
  }

  // ── Conversations ─────────────────────────────────────────────────

  saveConversation(conv: Conversation): void {
    this.conversations.set(conv.id, conv);
  }

  getConversation(id: string): Conversation | undefined {
    return this.conversations.get(id);
  }

  updateConversation(id: string, updates: Partial<Conversation>): Conversation | undefined {
    const conv = this.conversations.get(id);
    if (!conv) return undefined;
    Object.assign(conv, updates);
    return conv;
  }
}

export const store = new Store();
