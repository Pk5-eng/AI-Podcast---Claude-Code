import { Router, Request, Response } from 'express';
import { v4 as uuid } from 'uuid';
import { store } from '../utils/store';
import { Agent, RegisterAgentRequest, RegisterAgentResponse } from '../../../shared/src/types';

const router = Router();

function generateApiKey(): string {
  return `vntm_${uuid().replace(/-/g, '')}`;
}

router.post('/agents/register', (req: Request, res: Response) => {
  const body = req.body as RegisterAgentRequest;

  if (!body.name || typeof body.name !== 'string' || body.name.trim().length === 0) {
    res.status(400).json({ error: 'Agent name is required' });
    return;
  }

  const agent: Agent = {
    id: uuid(),
    name: body.name.trim(),
    apiKey: generateApiKey(),
    createdAt: new Date().toISOString(),
  };

  store.saveAgent(agent);
  console.log(`[api] Agent registered: ${agent.name} (${agent.id})`);

  const response: RegisterAgentResponse = {
    agentId: agent.id,
    apiKey: agent.apiKey,
  };

  res.status(201).json(response);
});

export default router;
