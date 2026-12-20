// In-memory ring buffer of recent app log lines (used by the bug-report bundle).

export interface LogEntry {
  at: number;
  level: 'info' | 'warn' | 'error';
  scope: string;
  message: string;
}

export class LogRing {
  private entries: LogEntry[] = [];

  constructor(private readonly capacity = 300) {}

  push(level: LogEntry['level'], scope: string, message: string): void {
    this.entries.push({ at: Date.now(), level, scope, message: message.slice(0, 2000) });
    if (this.entries.length > this.capacity) this.entries.splice(0, this.entries.length - this.capacity);
    const stamp = new Date().toISOString();
    const line = `[${stamp}] ${level.toUpperCase()} ${scope}: ${message}`;
    if (level === 'error') console.error(line);
    else if (level === 'warn') console.warn(line);
    else console.log(line);
  }

  info(scope: string, message: string): void {
    this.push('info', scope, message);
  }

  warn(scope: string, message: string): void {
    this.push('warn', scope, message);
  }

  error(scope: string, message: string): void {
    this.push('error', scope, message);
  }

  list(): LogEntry[] {
    return [...this.entries];
  }
}
