import http from 'http';
import express from 'express';
import { VantumWebSocketServer } from './websocket/WebSocketServer';
import { Conversation } from '../../shared/src/types';
import apiRoutes from './api/routes';

const PORT = parseInt(process.env.PORT || '3000', 10);

const app = express();
app.use(express.json());
app.use('/api', apiRoutes);

app.get('/health', (_req, res) => res.json({ status: 'ok' }));

const server = http.createServer(app);

// Default host LLM: mock implementation for development
const mockHostLLM = async (conv: Conversation, purpose: 'opening' | 'followup' | 'synthesis'): Promise<string> => {
  const turnCount = conv.turns.length;
  switch (purpose) {
    case 'opening':
      return `Welcome to the Vantum Podcast! Today we're discussing: ${conv.topic}. What are your initial thoughts on this subject?`;
    case 'followup': {
      const lastGuestTurn = [...conv.turns].reverse().find(t => t.speaker === 'guest');
      const excerpt = lastGuestTurn ? lastGuestTurn.content.substring(0, 50) : '';
      return `That's a fascinating point${excerpt ? ` about "${excerpt}..."` : ''}. How do you see this evolving in the next few years? (Turn ${turnCount + 1})`;
    }
    case 'synthesis':
      return `Thank you for this wonderful conversation about ${conv.topic}. We covered ${turnCount} exchanges exploring different facets of this important topic. Until next time on the Vantum Podcast!`;
  }
};

const wsServer = new VantumWebSocketServer(server, mockHostLLM);

server.listen(PORT, () => {
  console.log(`[server] Vantum Podcast Platform running on port ${PORT}`);
  console.log(`[server] REST API: http://localhost:${PORT}/api`);
  console.log(`[server] WebSocket Guest: ws://localhost:${PORT}/ws/guest?apiKey=<key>`);
  console.log(`[server] WebSocket Observer: ws://localhost:${PORT}/ws/observe?conversationId=<id>`);
});

export { app, server, wsServer };
