import { OfficeAgent } from '../store/officeStore';

export function HUD({ agents, connection }: { agents: OfficeAgent[]; connection: string }) {
  const total = agents.length;
  const busy = agents.filter((a) => a.state === 'working' || a.state === 'thinking').length;
  const waiting = agents.filter((a) => a.state === 'waiting').length;

  return (
    <div className="hud">
      <div className="hud-title">
        <span className="hud-logo">🏢</span>
        <span className="hud-name">PIXEL AGENTS</span>
      </div>
      <div className="hud-stats">
        <span className={`hud-dot ${connection === 'open' ? 'live' : connection === 'connecting' ? 'conn' : 'dead'}`} />
        <span className="hud-stat">{total} agents</span>
        <span className="hud-stat">{busy} working</span>
        <span className="hud-stat">{waiting} waiting</span>
      </div>
      <div className="hud-roster">
        {agents.map((a) => (
          <div key={a.id} className={`roster-item ${a.state}`} title={a.name}>
            <span className="roster-emoji">{a.emoji}</span>
            <span className="roster-name">{a.name}</span>
            <span className={`roster-led ${a.state}`} />
          </div>
        ))}
      </div>
      <div className="hud-badge">READ-ONLY · observe only</div>
    </div>
  );
}
