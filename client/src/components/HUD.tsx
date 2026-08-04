import { useState } from 'react';
import { OfficeAgent } from '../store/officeStore';

export function HUD({ agents, connection }: { agents: OfficeAgent[]; connection: string }) {
  const [minimized, setMinimized] = useState(false);
  const total = agents.length;
  const busy = agents.filter((a) => a.state === 'working' || a.state === 'thinking').length;
  const waiting = agents.filter((a) => a.state === 'waiting').length;

  return (
    <div className={`hud ${minimized ? 'minimized' : ''}`}>
      <div className="hud-title">
        <span className="hud-logo">🏢</span>
        <span className="hud-name">PIXEL AGENTS</span>
        <button
          className="hud-minbtn"
          onClick={() => setMinimized((m) => !m)}
          title={minimized ? 'Restore panel' : 'Minimize panel'}
        >
          {minimized ? '+' : '–'}
        </button>
      </div>
      {!minimized && (
        <>
          <div className="hud-stats">
            <span className={`hud-dot ${connection === 'open' ? 'live' : connection === 'connecting' ? 'conn' : 'dead'}`} />
            <span className="hud-stat">{total} agents</span>
            <span className="hud-stat">{busy} working</span>
            <span className="hud-stat">{waiting} waiting</span>
          </div>
          <div className="hud-roster">
            {agents.map((a) => (
              <div key={a.id} className={`roster-item ${a.state} ${a.presence === 'gone' ? 'gone' : ''}`} title={`${a.name} · ${a.presence === 'gone' ? 'out of office' : 'in office'}`}>
                <span className="roster-emoji">{a.emoji}</span>
                <span className="roster-name">{a.name}</span>
                {a.presence === 'gone' ? (
                  <span className="roster-away">away</span>
                ) : (
                  <>
                    {!a.principal && <span className="roster-sub" title="sub-agent">sub</span>}
                    <span className={`roster-led ${a.state}`} />
                  </>
                )}
              </div>
            ))}
          </div>
          <div className="hud-badge">READ-ONLY · observe only</div>
        </>
      )}
    </div>
  );
}
