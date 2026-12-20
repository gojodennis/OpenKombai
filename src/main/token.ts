// Local control-API bearer token stored in the OpenKombai data root.
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';

export function dataRoot(): string {
  return process.env.OPENKOMBAI_HOME || path.join(os.homedir(), '.openkombai');
}

export function tokenPath(root = dataRoot()): string {
  return path.join(root, 'mcp-token');
}

export function readToken(root = dataRoot()): string | null {
  try {
    const token = fs.readFileSync(tokenPath(root), 'utf8').trim();
    return token || null;
  } catch {
    return null;
  }
}

export function ensureToken(root = dataRoot()): string {
  const existing = readToken(root);
  if (existing) return existing;
  fs.mkdirSync(root, { recursive: true });
  const token = crypto.randomBytes(24).toString('hex');
  fs.writeFileSync(tokenPath(root), token, { encoding: 'utf8', mode: 0o600 });
  return token;
}
