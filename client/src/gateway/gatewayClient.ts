/**
 * Browser-side gateway client.
 * Connects to the WS proxy (which handles auth + read-only enforcement).
 */
export interface AgentInfo {
  id: string;
  name?: string;
  emoji?: string;
  identity?: { name?: string; emoji?: string };
  model?: { primary?: string };
  workspace?: string;
}

export interface SessionInfo {
  sessionKey?: string;
  sessionId?: string;
  agentId?: string;
  label?: string;
  title?: string;
  lastActiveAtMs?: number;
  status?: string;
  [k: string]: unknown;
}

export type GatewayEventHandler = (event: string, payload: any) => void;

export class GatewayClient {
  private ws: WebSocket | null = null;
  private url: string;
  private handlers = new Set<GatewayEventHandler>();
  private pending = new Map<string, { resolve: (v: any) => void; reject: (e: Error) => void }>();
  private idCounter = 1;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  onStatus: ((status: 'connecting' | 'open' | 'closed', info?: string) => void) | null = null;

  constructor(path = '/pixel-agents/ws') {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    this.url = `${proto}//${location.host}${path}`;
  }

  connect() {
    this.onStatus?.('connecting');
    const ws = new WebSocket(this.url);
    this.ws = ws;

    ws.onopen = () => {
      this.onStatus?.('open');
    };

    ws.onmessage = (ev) => {
      let msg: any;
      try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.type === 'res' && msg.id) {
        const p = this.pending.get(String(msg.id));
        if (p) {
          this.pending.delete(String(msg.id));
          if (msg.error) p.reject(new Error(msg.error.message || msg.error.code || 'error'));
          else p.resolve(msg.payload ?? msg);
        }
      } else if (msg.type === 'event') {
        for (const h of this.handlers) h(msg.event, msg.payload);
      }
    };

    ws.onclose = () => {
      this.onStatus?.('closed');
      this.reconnectTimer = setTimeout(() => this.connect(), 3000);
    };

    ws.onerror = () => { /* onclose handles it */ };
  }

  onEvent(handler: GatewayEventHandler) {
    this.handlers.add(handler);
    return () => this.handlers.delete(handler);
  }

  request<T = any>(method: string, params: any = {}): Promise<T> {
    return new Promise((resolve, reject) => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
        reject(new Error('not connected'));
        return;
      }
      const id = String(this.idCounter++);
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ type: 'req', id, method, params }));
      setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`timeout: ${method}`));
        }
      }, 15000);
    });
  }

  disconnect() {
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.ws?.close();
    this.ws = null;
  }
}
