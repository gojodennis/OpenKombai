// Preload bridge: exposes a narrow invoke/on surface to the renderer.
// No Node APIs and no arbitrary ipcRenderer access leak into page scripts.
import { contextBridge, ipcRenderer } from 'electron';
import { IPC, type IpcChannel } from '../shared/channels';

const ALLOWED = new Set<string>(Object.values(IPC));

function checkChannel(channel: string): void {
  if (!ALLOWED.has(channel) && channel !== IPC.agentStream) {
    throw new Error(`Blocked IPC channel: ${channel}`);
  }
}

contextBridge.exposeInMainWorld('okb', {
  invoke: (channel: IpcChannel | string, method: string, params?: unknown): Promise<unknown> => {
    checkChannel(channel);
    return ipcRenderer.invoke(channel, method, params ?? {});
  },
  on: (channel: IpcChannel | string, listener: (data: unknown) => void): (() => void) => {
    checkChannel(channel);
    const wrapped = (_event: unknown, data: unknown) => listener(data);
    ipcRenderer.on(channel, wrapped);
    return () => ipcRenderer.removeListener(channel, wrapped);
  },
  platform: process.platform,
});
