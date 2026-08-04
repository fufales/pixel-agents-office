import { useOfficeStore } from '../store/officeStore';

// Information-disclosure guard: never show full session keys or absolute
// filesystem paths to anonymous viewers of the public URL.
function truncateKey(s: string | undefined, max = 28): string | undefined {
  if (!s) return undefined;
  if (s.length <= max) return s;
  return `${s.slice(0, max)}…`;
}

function basenamePath(p: string | undefined): string | undefined {
  if (!p) return undefined;
  const parts = p.split(/[/\\]/).filter(Boolean);
  const name = parts[parts.length - 1] || p;
  return truncateKey(name, 40);
}

export function SessionPanel() {
  const selected = useOfficeStore((s) => s.selectedAgent);
  const agents = useOfficeStore((s) => s.agents);
  const events = useOfficeStore((s) => s.events);

  if (!selected) return null;
  const agent = agents[selected];
  if (!agent) return null;

  const agentEvents = events.filter((e) => e.agentId === selected).slice(-12).reverse();
  const stateLabel = {
    idle: 'Idle', working: 'Working', thinking: 'Thinking', waiting: 'Waiting for input', error: 'Error',
  }[agent.state];

  return (
    <div className="session-panel">
      <div className="session-head">
        <span className="session-emoji">{agent.emoji}</span>
        <div>
          <div className="session-name">{agent.name}</div>
          <div className="session-id">{agent.id}</div>
        </div>
        <button className="session-close" onClick={() => useOfficeStore.getState().selectAgent(null)}>✕</button>
      </div>

      <div className="session-row">
        <span className="session-label">Status</span>
        <span className={`session-status ${agent.state}`}>{stateLabel}</span>
      </div>
      {agent.model && (
        <div className="session-row">
          <span className="session-label">Model</span>
          <span className="session-value">{agent.model}</span>
        </div>
      )}
      {agent.workspace && (
        <div className="session-row">
          <span className="session-label">Workspace</span>
          <span className="session-value mono" title={agent.workspace}>{basenamePath(agent.workspace)}</span>
        </div>
      )}
      {agent.sessionKey && (
        <div className="session-row">
          <span className="session-label">Session</span>
          <span className="session-value mono" title={agent.sessionKey}>{truncateKey(agent.sessionKey)}</span>
        </div>
      )}
      {agent.activity?.text && (
        <div className="session-row">
          <span className="session-label">Now</span>
          <span className="session-value">{agent.activity.text}</span>
        </div>
      )}

      <div className="session-events-title">Recent activity</div>
      <div className="session-events">
        {agentEvents.length === 0 && <div className="session-empty">No activity yet</div>}
        {agentEvents.map((e) => (
          <div key={e.id} className="session-event">
            <span className="event-time">{new Date(e.ts).toLocaleTimeString()}</span>
            <span className="event-text">{e.text}</span>
          </div>
        ))}
      </div>
      <div className="session-foot">Read-only view · no input allowed</div>
    </div>
  );
}
