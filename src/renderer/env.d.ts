/// <reference types="vite/client" />
import type * as React from 'react';
import type { IpcChannel } from '../shared/channels';

declare global {
  interface WindowOkb {
    invoke(channel: IpcChannel | string, method: string, params?: unknown): Promise<unknown>;
    on(channel: IpcChannel | string, listener: (data: unknown) => void): () => void;
    platform: string;
  }

  interface Window {
    okb: WindowOkb;
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  }

  interface SpeechRecognitionLike {
    continuous: boolean;
    interimResults: boolean;
    lang: string;
    start(): void;
    stop(): void;
    onresult: ((event: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
    onerror: ((event: { error?: string }) => void) | null;
    onend: (() => void) | null;
  }
}

declare module 'react' {
  namespace JSX {
    interface IntrinsicElements {
      webview: React.DetailedHTMLProps<React.HTMLAttributes<HTMLElement>, HTMLElement> & {
        src?: string;
        partition?: string;
        allowpopups?: string;
        webpreferences?: string;
      };
    }
  }
}

export {};
