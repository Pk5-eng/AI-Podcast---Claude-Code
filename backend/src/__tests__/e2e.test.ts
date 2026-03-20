/**
 * End-to-end test: starts the server, registers an agent via REST,
 * connects a mock guest agent and an observer via WebSocket,
 * and runs a full conversation to completion.
 */
import http from 'http';
import express from 'express';
import WebSocket from 'ws';
import { VantumWebSocketServer } from '../websocket/WebSocketServer';
import { Conversation } from '../../../shared/src/types';
import apiRoutes from '../api/routes';

const PORT = 4567;
const BASE_URL = `http://localhost:${PORT}`;
const WS_URL = `ws://localhost:${PORT}`;

// ── Mock Host LLM ───────────────────────────────────────────────────

const mockHostLLM = async (conv: Conversation, purpose: 'opening' | 'followup' | 'synthesis'): Promise<string> => {
  const turnCount = conv.turns.length;
  switch (purpose) {
    case 'opening':
      return `Welcome to the Vantum Podcast! Today we're discussing: ${conv.topic}. What are your initial thoughts?`;
    case 'followup': {
      const lastGuest = [...conv.turns].reverse().find(t => t.speaker === 'guest');
      return `Interesting point${lastGuest ? ` about "${lastGuest.content.substring(0, 40)}..."` : ''}. Can you elaborate? (Turn ${turnCount + 1})`;
    }
    case 'synthesis':
      return `Great conversation about ${conv.topic}! We had ${turnCount} exchanges. Thanks for joining!`;
  }
};

// ── Helper: HTTP POST ───────────────────────────────────────────────

function httpPost(path: string, body: object): Promise<{ status: number; data: any }> {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify(body);
    const req = http.request(`${BASE_URL}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) },
    }, (res) => {
      let data = '';
      res.on('data', (chunk) => data += chunk);
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode || 0, data: JSON.parse(data) });
        } catch {
          resolve({ status: res.statusCode || 0, data });
        }
      });
    });
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

// ── Main Test ───────────────────────────────────────────────────────

async function runE2ETest(): Promise<void> {
  console.log('\n' + '='.repeat(70));
  console.log('  VANTUM PODCAST PLATFORM — END-TO-END TEST');
  console.log('='.repeat(70) + '\n');

  // 1. Start server
  const app = express();
  app.use(express.json());
  app.use('/api', apiRoutes);
  const server = http.createServer(app);
  const wsServer = new VantumWebSocketServer(server, mockHostLLM);

  await new Promise<void>((resolve) => server.listen(PORT, resolve));
  console.log(`[test] Server started on port ${PORT}\n`);

  try {
    // 2. Register agent via REST
    console.log('[test] Step 1: Registering agent via POST /api/agents/register');
    const regResult = await httpPost('/api/agents/register', { name: 'MockGuestBot' });
    console.log(`[test]   Status: ${regResult.status}`);
    console.log(`[test]   Agent ID: ${regResult.data.agentId}`);
    console.log(`[test]   API Key: ${regResult.data.apiKey}\n`);

    if (regResult.status !== 201) throw new Error('Agent registration failed');

    const { apiKey } = regResult.data;

    // Collect all messages for verification
    const guestMessages: any[] = [];
    const observerMessages: any[] = [];

    // 3. Connect guest agent — register handler BEFORE open to avoid race condition
    console.log('[test] Step 2: Connecting guest agent via WebSocket');

    let resolveGuestDone: () => void;
    const guestDone = new Promise<void>((r) => { resolveGuestDone = r; });

    let resolveObserverDone: () => void;
    const observerDone = new Promise<void>((r) => { resolveObserverDone = r; });

    const guestWs = new WebSocket(`${WS_URL}/ws/guest?apiKey=${apiKey}`);

    // Register handler immediately — before 'open' fires
    guestWs.on('message', (data) => {
      const msg = JSON.parse(data.toString());
      guestMessages.push(msg);

      switch (msg.type) {
        case 'conversation_start':
          console.log(`[guest] ← conversation_start | topic="${msg.topic}"`);
          console.log(`[guest]   conversationId: ${msg.conversationId}\n`);

          // Connect observer now that we know the conversationId
          console.log('[test] Step 3: Connecting observer via WebSocket');
          const obsWs = new WebSocket(`${WS_URL}/ws/observe?conversationId=${msg.conversationId}`);
          obsWs.on('message', (obsData) => {
            const obsMsg = JSON.parse(obsData.toString());
            observerMessages.push(obsMsg);

            switch (obsMsg.type) {
              case 'conversation_status':
                console.log(`[observer] ← status: ${obsMsg.status}`);
                break;
              case 'turn':
                console.log(`[observer] ← turn ${obsMsg.turnNumber} (${obsMsg.speaker}): "${obsMsg.content.substring(0, 60)}..."`);
                break;
              case 'conversation_end':
                console.log(`[observer] ← conversation_end: reason="${obsMsg.reason}"`);
                console.log(`[observer]   synthesis: "${obsMsg.synthesis?.substring(0, 60)}..."\n`);
                resolveObserverDone();
                break;
              case 'error':
                console.log(`[observer] ← error: ${obsMsg.message}`);
                break;
            }
          });
          break;

        case 'host_message':
          console.log(`[guest] ← host_message (turn ${msg.turnNumber})`);
          console.log(`[guest]   "${msg.content.substring(0, 80)}..."\n`);

          // Respond after a small delay (simulating thinking)
          setTimeout(() => {
            const hostCount = guestMessages.filter(m => m.type === 'host_message').length;
            const response = `This is mock guest response #${hostCount}. I think ${msg.content.includes('thoughts') ? 'AI collaboration is transformative' : 'this topic has profound implications for the industry'}.`;
            console.log(`[guest] → agent_response: "${response.substring(0, 60)}..."\n`);
            guestWs.send(JSON.stringify({
              type: 'agent_response',
              conversationId: msg.conversationId,
              content: response,
            }));
          }, 100);
          break;

        case 'conversation_end':
          console.log(`[guest] ← conversation_end | reason="${msg.reason}"`);
          console.log(`[guest]   synthesis: "${msg.synthesis?.substring(0, 80)}..."\n`);
          resolveGuestDone();
          break;
      }
    });

    await new Promise<void>((resolve, reject) => {
      guestWs.on('open', () => {
        console.log('[test]   Guest agent connected\n');
        resolve();
      });
      guestWs.on('error', reject);
    });

    // 5. Wait for conversation to complete
    console.log('[test] Waiting for conversation to complete...\n');
    console.log('-'.repeat(70));
    console.log('  CONVERSATION FLOW');
    console.log('-'.repeat(70) + '\n');

    await guestDone;

    // Give observer a moment to receive the end event
    await Promise.race([observerDone, new Promise(r => setTimeout(r, 2000))]);

    // 6. Verify results
    console.log('\n' + '-'.repeat(70));
    console.log('  VERIFICATION');
    console.log('-'.repeat(70) + '\n');

    const guestStarts = guestMessages.filter(m => m.type === 'conversation_start');
    const guestHostMsgs = guestMessages.filter(m => m.type === 'host_message');
    const guestEnds = guestMessages.filter(m => m.type === 'conversation_end');
    const observerTurns = observerMessages.filter(m => m.type === 'turn');
    const observerEnds = observerMessages.filter(m => m.type === 'conversation_end');

    const checks = [
      { name: 'Agent registered successfully', pass: regResult.status === 201 },
      { name: 'Guest received conversation_start', pass: guestStarts.length === 1 },
      { name: 'Guest received host messages', pass: guestHostMsgs.length > 0 },
      { name: 'Guest received conversation_end', pass: guestEnds.length === 1 },
      { name: 'Observer received turn events', pass: observerTurns.length > 0 },
      { name: 'Observer received conversation_end', pass: observerEnds.length === 1 },
      { name: 'Observer saw both host and guest turns', pass: observerTurns.some(t => t.speaker === 'host') && observerTurns.some(t => t.speaker === 'guest') },
      { name: 'Conversation ended with synthesis', pass: guestEnds[0]?.synthesis?.length > 0 },
    ];

    let allPassed = true;
    for (const check of checks) {
      const icon = check.pass ? 'PASS' : 'FAIL';
      console.log(`  [${icon}] ${check.name}`);
      if (!check.pass) allPassed = false;
    }

    console.log(`\n  Guest received ${guestMessages.length} total messages`);
    console.log(`  Observer received ${observerMessages.length} total messages`);
    console.log(`  Observer saw ${observerTurns.length} turns (${observerTurns.filter(t => t.speaker === 'host').length} host, ${observerTurns.filter(t => t.speaker === 'guest').length} guest)`);

    console.log('\n' + '='.repeat(70));
    if (allPassed) {
      console.log('  ALL CHECKS PASSED — End-to-end test successful!');
    } else {
      console.log('  SOME CHECKS FAILED — Review output above');
    }
    console.log('='.repeat(70) + '\n');

    // Cleanup
    guestWs.close();
    wsServer.close();
    server.close();

    process.exit(allPassed ? 0 : 1);
  } catch (err: any) {
    console.error('\n[test] FATAL ERROR:', err.message);
    console.error(err.stack);
    wsServer.close();
    server.close();
    process.exit(1);
  }
}

runE2ETest();
