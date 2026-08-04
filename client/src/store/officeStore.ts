import { create } from 'zustand';

export type AgentState = 'idle' | 'working' | 'thinking' | 'waiting' | 'error';

// Office lifecycle: who is physically in the office right now.
// - 'present': at a desk (may be working or idling/roaming)
// - 'leaving': walking out the door (animation in progress)
// - 'gone': not in the office, but can walk back in on new work
export type Presence = 'present' | 'leaving' | 'gone';

export interface AgentActivity {
  toolName?: string;
  toolMeta?: string;
  startedAt?: number;
  text?: string;      // bubble text
  bubbleType?: 'tool' | 'thinking' | 'result' | 'error' | 'wait' | 'idle' | 'processing';
}

export interface OfficeAgent {
  id: string;
  name: string;
  emoji: string;
  palette: string;          // sprite palette key
  desk: number;             // desk index 0..7
  connected: boolean;
  state: AgentState;
  activity: AgentActivity | null;
  lastActiveAt: number;
  presence: Presence;       // office lifecycle state
  principal: boolean;       // configured agent (never leaves) vs sub-agent/visitor
  sessionKey?: string;
  model?: string;
  workspace?: string;
  busy: boolean;
}

interface OfficeStore {
  agents: Record<string, OfficeAgent>;
  order: string[];           // desk order
  connection: 'connecting' | 'open' | 'closed';
  gatewayInfo: string;
  totalTokens: number;
  sessionCount: number;
  selectedAgent: string | null;
  events: GatewayEventLog[];
  setConnection: (c: OfficeStore['connection'], info?: string) => void;
  upsertAgent: (a: Partial<OfficeAgent> & { id: string }) => void;
  setActivity: (agentId: string, activity: AgentActivity | null) => void;
  setState: (agentId: string, state: AgentState) => void;
  setPresence: (agentId: string, presence: Presence) => void;
  selectAgent: (id: string | null) => void;
  addEvent: (e: GatewayEventLog) => void;
  clearEvents: () => void;
}

export interface GatewayEventLog {
  id: number;
  ts: number;
  agentId?: string;
  kind: string;       // 'tool' | 'message' | 'session' | 'system'
  text: string;
}

let eventId = 0;

export const useOfficeStore = create<OfficeStore>((set, get) => ({
  agents: {},
  order: [],
  connection: 'connecting',
  gatewayInfo: '',
  totalTokens: 0,
  sessionCount: 0,
  selectedAgent: null,
  events: [],

  setConnection: (c, info) => set({ connection: c, gatewayInfo: info ?? '' }),

  upsertAgent: (a) => {
    const existing = get().agents[a.id];
    const merged: OfficeAgent = {
      id: a.id,
      name: a.name ?? existing?.name ?? a.id,
      emoji: a.emoji ?? existing?.emoji ?? '🤖',
      palette: a.palette ?? existing?.palette ?? 'teal',
      desk: a.desk ?? existing?.desk ?? 0,
      connected: a.connected ?? existing?.connected ?? true,
      state: a.state ?? existing?.state ?? 'idle',
      activity: a.activity !== undefined ? a.activity : existing?.activity ?? null,
      lastActiveAt: a.lastActiveAt ?? existing?.lastActiveAt ?? Date.now(),
      presence: a.presence ?? existing?.presence ?? 'present',
      principal: a.principal ?? existing?.principal ?? false,
      sessionKey: a.sessionKey ?? existing?.sessionKey,
      model: a.model ?? existing?.model,
      workspace: a.workspace ?? existing?.workspace,
      busy: a.busy ?? existing?.busy ?? false,
    };
    set((s) => {
      const agents = { ...s.agents, [a.id]: merged };
      const order = s.order.includes(a.id) ? s.order : [...s.order, a.id];
      return { agents, order };
    });
  },

  // Activity + auto-revive: any real work pulls a 'gone' agent back into the office.
  setActivity: (agentId, activity) => set((s) => ({
    agents: {
      ...s.agents,
      [agentId]: {
        ...s.agents[agentId],
        activity,
        lastActiveAt: Date.now(),
        state: activity ? (activity.bubbleType === 'error' ? 'error' : 'working') : 'idle',
        presence: activity && s.agents[agentId]?.presence === 'gone' ? 'present' : s.agents[agentId]?.presence ?? 'present',
      },
    },
  })),

  setState: (agentId, state) => set((s) => ({
    agents: {
      ...s.agents,
      [agentId]: {
        ...s.agents[agentId],
        state,
        presence: state !== 'idle' && s.agents[agentId]?.presence === 'gone' ? 'present' : s.agents[agentId]?.presence ?? 'present',
      },
    },
  })),

  setPresence: (agentId, presence) => set((s) => ({
    agents: {
      ...s.agents,
      [agentId]: { ...s.agents[agentId], presence },
    },
  })),

  selectAgent: (id) => set({ selectedAgent: id }),

  addEvent: (e) => set((s) => ({
    events: [...s.events.slice(-199), { ...e, id: ++eventId }],
  })),

  clearEvents: () => set({ events: [] }),
}));
