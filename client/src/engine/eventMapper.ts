/**
 * Maps gateway v4 events to agent activities + character animations.
 * This is the "brain" that makes characters react to real agent work.
 */
import { useOfficeStore, OfficeAgent, AgentActivity } from '../store/officeStore';

const PALETTES = ['teal', 'purple', 'green', 'blue', 'red', 'orange', 'pink', 'cyan', 'lime', 'amber'];

/**
 * Sub-agent session keys look like `agent:<parent>:subagent:<uuid>` (also
 * `:sub:`). Sub-agent events carry the PARENT's agentId, so the session key
 * is the only way to give each spawned sub-agent its own character.
 * Returns a unique office id like `sub:8c7af703-...` or null.
 */
function subAgentIdFromKey(sessionKey: string): string | null {
  const parts = (sessionKey || '').split(':');
  const idx = parts.findIndex((p) => p === 'subagent' || p === 'sub');
  if (idx === -1 || idx >= parts.length - 1) return null;
  const suffix = parts[idx + 1];
  return suffix ? `sub:${suffix}` : null;
}

// Agent id -> palette assignment (stable per runtime)
const paletteMap = new Map<string, string>();
export function paletteFor(agentId: string): string {
  let p = paletteMap.get(agentId);
  if (!p) {
    p = PALETTES[paletteMap.size % PALETTES.length];
    paletteMap.set(agentId, p);
  }
  return p;
}

// Tool name -> bubble text template
function toolBubble(toolName: string, meta?: string): AgentActivity {
  const n = (toolName || '').toLowerCase();
  const m = (meta || '').replace(/\s+/g, ' ').slice(0, 48);
  let text = '';
  if (n.includes('exec') || n.includes('command')) text = m ? `Running: ${m}` : 'Running command...';
  else if (n.includes('read') || n.includes('view')) text = m ? `Reading: ${m}` : 'Reading files...';
  else if (n.includes('write') || n.includes('edit') || n.includes('apply_patch')) text = m ? `Writing: ${m}` : 'Writing code...';
  else if (n.includes('web_search')) text = m ? `Searching: ${m}` : 'Searching the web...';
  else if (n.includes('web_fetch') || n.includes('fetch')) text = m ? `Fetching: ${m}` : 'Fetching URL...';
  else if (n.includes('memory')) text = 'Searching memory...';
  else if (n.includes('image') || n.includes('screen')) text = 'Analyzing image...';
  else if (n.includes('spawn') || n.includes('subagent')) text = 'Spawning sub-agent...';
  else if (n.includes('process')) text = 'Managing process...';
  else if (n.includes('cron') || n.includes('schedule')) text = 'Scheduling task...';
  else if (n.includes('search') || n.includes('query')) text = m ? `Searching: ${m}` : 'Searching...';
  else text = m ? `${toolName}: ${m}` : `${toolName}...`;

  return { toolName, toolMeta: meta, bubbleType: 'tool', text, startedAt: Date.now() };
}

/**
 * Process an inbound gateway event and update the store.
 * Returns the affected agentId if any.
 */
export function processGatewayEvent(event: string, payload: any): string | null {
  const store = useOfficeStore.getState();

  // ── agents.list response handled elsewhere (hydrateAgents) ──

  // ── agent stream events (the big one) ──
  if (event === 'agent' && payload) {
    const { sessionKey, agentId, stream, data } = payload;
    // Sub-agents: unique character per spawn (parent agentId is not unique)
    const subId = subAgentIdFromKey(sessionKey);
    const id = subId || agentId || (sessionKey && sessionKey.split(':')[1]);
    if (!id || !data) return null;
    let agent = store.agents[id];
    if (!agent) {
      // Unknown agent doing real work → pull them into the office (fills desks).
      // New agents walk in through the door and grab a free desk.
      const title = data.title || data.taskTitle || '';
      store.upsertAgent({
        id,
        name: subId ? (title.slice(0, 18) || 'sub-agent') : id,
        emoji: subId ? '🛠️' : '🤖',
        palette: paletteFor(id),
        presence: 'present',
        principal: !subId, // configured agents are permanent; subs are visitors
        sessionKey,
      });
      agent = useOfficeStore.getState().agents[id];
      if (!agent) return null;
    }
    if (agent.presence === 'gone') {
      // Any work revives a departed agent (infinite loop: leave → come back)
      store.setPresence(id, 'present');
    }

    if (stream === 'item') {
      const kind = data.kind;
      const phase = data.phase; // 'start' | 'end'
      const toolName = data.name || data.toolName || 'tool';
      const status = data.status;
      const meta = data.meta || data.title || '';

      if (kind === 'thinking' || kind === 'message' || kind === 'assistant') {
        // LLM is streaming/thinking — show brain emoji
        if (phase === 'start' || !phase) {
          store.setActivity(id, { bubbleType: 'processing', text: 'Thinking…', startedAt: Date.now() });
        } else if (phase === 'end') {
          store.setActivity(id, null);
        }
      } else if (kind === 'tool' || kind === 'command' || kind === 'function') {
        if (phase === 'start' || status === 'running') {
          store.setActivity(id, toolBubble(toolName, meta));
          store.addEvent({ agentId: id, kind: 'tool', text: `🔧 ${toolName}`, ts: Date.now() });
        } else if (phase === 'end' || status === 'completed' || status === 'error') {
          const done: AgentActivity = status === 'error'
            ? { toolName, bubbleType: 'error', text: `Error in ${toolName}`, startedAt: Date.now() }
            : { toolName, bubbleType: 'result', text: `Done: ${toolName}`, startedAt: Date.now() };
          store.setActivity(id, done);
          // After a beat, back to idle (handled by bubble TTL in engine)
          setTimeout(() => {
            const cur = useOfficeStore.getState().agents[id];
            if (cur && cur.activity?.bubbleType === done.bubbleType) {
              useOfficeStore.getState().setActivity(id, null);
            }
          }, 2500);
        }
      }
    } else if (stream === 'usage') {
      // token usage deltas
      const out = data.outputTokens || 0;
      const inp = data.inputTokens || 0;
      if (out || inp) {
        // lightweight: just bump total
        useOfficeStore.setState((s) => ({ totalTokens: s.totalTokens + (out + inp) }));
      }
    }
    return id;
  }

  // ── session events ──
  if (event === 'session.observer' || event === 'session.changed') {
    const { sessionKey, agentId, headline, status } = payload || {};
    const subId = subAgentIdFromKey(sessionKey);
    const id = subId || agentId || (sessionKey && sessionKey.split(':')[1]);
    if (id) {
      if (!store.agents[id]) {
        // New session for an unknown agent → welcome them into the office
        store.upsertAgent({
          id,
          name: subId ? 'sub-agent' : id,
          emoji: subId ? '🛠️' : '🤖',
          palette: paletteFor(id),
          presence: 'present',
          principal: !subId,
          sessionKey,
        });
      } else if (store.agents[id].presence === 'gone') {
        store.setPresence(id, 'present');
      }
      const agent = store.agents[id];
      if (agent) {
        if (headline) {
          // Detect LLM thinking/processing: use brain emoji instead of thought cloud
          const isProcessing = /working|sifting|generating|streaming|thinking|processing|reasoning/i.test(headline);
          store.setActivity(id, {
            bubbleType: isProcessing ? 'processing' : 'thinking',
            text: isProcessing ? 'Thinking…' : headline,
            startedAt: Date.now(),
          });
          store.addEvent({ agentId: id, kind: 'session', text: headline, ts: Date.now() });
        }
        if (status === 'waiting' || payload?.waiting) {
          store.setState(id, 'waiting');
        }
      }
    }
    return id;
  }

  // ── task events ──
  if (event === 'task' && payload?.task) {
    const { agentId, status, title } = payload.task;
    if (agentId && store.agents[agentId] && status === 'running') {
      store.setActivity(agentId, { bubbleType: 'tool', text: title || 'Working...', startedAt: Date.now() });
    }
    return agentId || null;
  }

  return null;
}

/**
 * Hydrate the office with agents from agents.list + sessions.list.
 *
 * Idempotent: called at boot AND on periodic polls. New agents walk in
 * (presence defaults to 'present'); known agents keep their current
 * presence, so a poll never resurrects someone who left the office.
 */
export function hydrateAgents(agentsList: any[], sessionsList: any[]) {
  const store = useOfficeStore.getState();
  const DESKS = 8;
  const byId = new Map<string, any>((agentsList || []).map((a) => [a.id, a]));

  // Active sessions -> which agents are "in the office" right now
  const activeAgentIds = new Set<string>();
  for (const s of sessionsList || []) {
    const sk = s.sessionKey || s.key || '';
    const agentId = s.agentId || (sk ? sk.split(':')[1] : null);
    if (agentId) activeAgentIds.add(agentId);
    if (sk.startsWith('agent:main:') && !activeAgentIds.has('main')) activeAgentIds.add('main');
  }
  // Always show configured agents (even if no active session)
  for (const a of agentsList || []) {
    activeAgentIds.add(a.id);
  }

  let desk = 0;
  const ordered = [...activeAgentIds].sort();
  for (const agentId of ordered) {
    const cfg = byId.get(agentId);
    const identity = cfg?.identity || {};
    const name = cfg?.name || identity?.name || agentId;
    const emoji = identity?.emoji || cfg?.emoji || '🤖';
    const session = (sessionsList || []).find((s) => (s.agentId === agentId) || (s.sessionKey || '').includes(`:${agentId}:`));
    store.upsertAgent({
      id: agentId,
      name,
      emoji,
      palette: paletteFor(agentId),
      desk: desk++ % DESKS,
      connected: true,
      principal: true, // configured agents are permanent office residents
      sessionKey: session?.sessionKey,
      model: cfg?.model?.primary,
      workspace: cfg?.workspace,
    });
  }
  store.setConnection('open', `${ordered.length} agents`);
  store.sessionCount = sessionsList?.length ?? 0;
}
