import { useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { OfficeEngine } from './engine/officeEngine';
import { GatewayClient } from './gateway/gatewayClient';
import { useOfficeStore } from './store/officeStore';
import { processGatewayEvent, hydrateAgents, paletteFor } from './engine/eventMapper';
import { prewarmPalette, CHARACTER_NAMES } from './engine/sprites';
import { HUD } from './components/HUD';
import { SessionPanel } from './components/SessionPanel';
import './app.css';

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<OfficeEngine | null>(null);
  const clientRef = useRef<GatewayClient | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    // Prewarm sprites for all palettes
    CHARACTER_NAMES.forEach(prewarmPalette);

    const canvas = canvasRef.current;
    if (!canvas) return;

    const engine = new OfficeEngine(canvas);
    engineRef.current = engine;
    engine.start();
    // Test/debug hook: exact character positions (read-only introspection)
    (window as any).__office = { snapshot: () => engine.debugSnapshot() };

    const client = new GatewayClient('/pixel-agents/ws');
    clientRef.current = client;
    client.onStatus = (status, info) => {
      useOfficeStore.getState().setConnection(status as any, info);
      if (status === 'open') setReady(true);
    };

    // Handle all gateway events
    client.onEvent((event, payload) => {
      processGatewayEvent(event, payload);
    });

    client.connect();

    // Bootstrap: fetch agents + sessions once connected
    const boot = async () => {
      try {
        const agentsRes: any = await client.request('agents.list', {});
        const agents = agentsRes?.agents || agentsRes?.data?.agents || [];
        let sessions: any[] = [];
        try {
          const sessRes: any = await client.request('sessions.list', { activeMinutes: 60 * 24 });
          sessions = sessRes?.sessions || sessRes?.data?.sessions || sessRes || [];
        } catch (e) {
          console.warn('sessions.list failed (ok, non-fatal):', e);
        }
        hydrateAgents(agents, sessions);
      } catch (e) {
        console.error('bootstrap failed:', e);
      }
    };
    // Wait for connection then boot
    const t = setInterval(() => {
      if (useOfficeStore.getState().connection === 'open') {
        clearInterval(t);
        boot();
      }
    }, 500);
    setTimeout(() => clearInterval(t), 15000);

    // Periodic sync: discover NEW agents/sessions and pull them into the
    // office so desks fill as more agents come online. Never disturbs
    // agents already present (hydrateAgents preserves presence).
    const poll = setInterval(async () => {
      const c = clientRef.current;
      if (!c || useOfficeStore.getState().connection !== 'open') return;
      try {
        const agentsRes: any = await c.request('agents.list', {});
        const agents = agentsRes?.agents || agentsRes?.data?.agents || [];
        const sessRes: any = await c.request('sessions.list', { activeMinutes: 60 * 24 });
        const sessions = sessRes?.sessions || sessRes?.data?.sessions || sessRes || [];
        hydrateAgents(agents, sessions);
      } catch (e) {
        // transient gateway blip — next poll will retry
      }
    }, 30_000);

    return () => {
      clearInterval(t);
      clearInterval(poll);
      engine.destroy();
      client.disconnect();
    };
  }, []);

  const connection = useOfficeStore((s) => s.connection);
  const agents = useOfficeStore(useShallow((s) => s.order.map((id) => s.agents[id]).filter(Boolean)));

  return (
    <div className="app-root">
      <canvas ref={canvasRef} className="office-canvas" />
      <HUD agents={agents} connection={connection} />
      <SessionPanel />
      {!ready && (
        <div className="boot-overlay">
          <div className="boot-box">
            <div className="boot-title">PIXEL AGENTS</div>
            <div className="boot-sub">connecting to gateway…</div>
            <div className="boot-bar"><div className="boot-bar-fill" /></div>
          </div>
        </div>
      )}
    </div>
  );
}
