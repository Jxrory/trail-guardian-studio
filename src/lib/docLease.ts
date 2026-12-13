export type LeaseMode = 'writer' | 'reader';

interface LeaseRecord {
  tabId: string;
  expiresAt: number;
}

interface LeaseEvents {
  onTakeover: () => void | Promise<void>;
}

const HEARTBEAT_MS = 5000;
const LEASE_TTL_MS = 15000;

function leaseKey(documentId: string): string {
  return `trail-guardian-lease:${documentId}`;
}

function readLease(documentId: string): LeaseRecord | null {
  try {
    const raw = localStorage.getItem(leaseKey(documentId));
    if (!raw) return null;
    const record = JSON.parse(raw) as LeaseRecord;
    if (!record || typeof record.tabId !== 'string' || typeof record.expiresAt !== 'number') return null;
    if (record.expiresAt <= Date.now()) return null;
    return record;
  } catch {
    return null;
  }
}

function writeLease(documentId: string, tabId: string): void {
  localStorage.setItem(
    leaseKey(documentId),
    JSON.stringify({ tabId, expiresAt: Date.now() + LEASE_TTL_MS } satisfies LeaseRecord),
  );
}

export class DocumentLease {
  readonly documentId: string;
  readonly tabId: string;
  private channel: BroadcastChannel | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private mode: LeaseMode = 'reader';
  private events: LeaseEvents;
  private released = false;

  constructor(documentId: string, tabId: string, events: LeaseEvents) {
    this.documentId = documentId;
    this.tabId = tabId;
    this.events = events;
    if (typeof BroadcastChannel !== 'undefined') {
      this.channel = new BroadcastChannel(`trail-guardian-lease:${documentId}`);
      this.channel.onmessage = (event: MessageEvent) => {
        const data = event.data as { type?: string; tabId?: string };
        if (data?.type === 'takeover' && data.tabId !== this.tabId && this.mode === 'writer') {
          void this.handleTakeoverRequest();
        }
      };
    }
  }

  getMode(): LeaseMode {
    return this.mode;
  }

  start(): LeaseMode {
    this.released = false;
    const existing = readLease(this.documentId);
    if (!existing || existing.tabId === this.tabId) {
      this.mode = 'writer';
      writeLease(this.documentId, this.tabId);
    } else {
      this.mode = 'reader';
    }
    this.startHeartbeat();
    return this.mode;
  }

  private startHeartbeat(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = setInterval(() => {
      if (this.released) return;
      if (this.mode === 'writer') {
        writeLease(this.documentId, this.tabId);
      }
    }, HEARTBEAT_MS);
  }

  private async handleTakeoverRequest(): Promise<void> {
    if (this.mode !== 'writer') return;
    await this.events.onTakeover();
    this.mode = 'reader';
    const record = readLease(this.documentId);
    if (record?.tabId === this.tabId) localStorage.removeItem(leaseKey(this.documentId));
    this.channel?.postMessage({ type: 'vacated', tabId: this.tabId });
  }

  async requestTakeover(): Promise<boolean> {
    if (this.released) return false;
    const existing = readLease(this.documentId);
    if (!existing || existing.tabId === this.tabId) {
      this.mode = 'writer';
      writeLease(this.documentId, this.tabId);
      return true;
    }
    if (!this.channel) return false;

    const vacated = new Promise<boolean>((resolve) => {
      const timeout = setTimeout(() => resolve(false), 3000);
      const previous = this.channel!.onmessage;
      this.channel!.onmessage = (event: MessageEvent) => {
        previous?.call(this.channel!, event);
        const data = event.data as { type?: string };
        if (data?.type === 'vacated') {
          clearTimeout(timeout);
          resolve(true);
        }
      };
      this.channel!.postMessage({ type: 'takeover', tabId: this.tabId });
    });

    if (!(await vacated)) return false;
    this.mode = 'writer';
    writeLease(this.documentId, this.tabId);
    return true;
  }

  release(broadcast = true): void {
    this.released = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    const record = readLease(this.documentId);
    if (record?.tabId === this.tabId) {
      localStorage.removeItem(leaseKey(this.documentId));
    }
    if (broadcast) this.channel?.postMessage({ type: 'vacated', tabId: this.tabId });
    this.channel?.close();
    this.channel = null;
  }
}
