import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import type { ChatMessage, ModelCatalog, Thread, ToolCallRecord } from '../../shared/types';
import { api, assetUrl, formatWhen, modelKeyLabel, type DraftAttachment } from '../api';
import { Markdown } from './Markdown';
import { ModelPicker } from './ModelPicker';

export interface StreamState {
  runId: string;
  text: string;
  tools: ToolCallRecord[];
}

interface Props {
  thread: Thread | null;
  streaming?: StreamState;
  running: boolean;
  catalog: ModelCatalog | null;
  catalogLoading: boolean;
  modelKey: string;
  onModelChange: (key: string) => void;
  onRefreshCatalog: () => void;
  attachments: DraftAttachment[];
  setAttachments: Dispatch<SetStateAction<DraftAttachment[]>>;
  onSend: (text: string, attachments: DraftAttachment[], modelKey: string) => Promise<void>;
  onStop: () => void;
  onExport: (format: 'md' | 'json') => Promise<void>;
  sendError?: string | null;
  projectName: string;
}

function readImageFiles(files: File[]): Promise<DraftAttachment[]> {
  return Promise.all(
    files
      .filter((f) => f.type.startsWith('image/'))
      .map(
        (file) =>
          new Promise<DraftAttachment>((resolve) => {
            const reader = new FileReader();
            reader.onload = () =>
              resolve({ kind: 'image', label: file.name || 'pasted-image.png', dataUrl: String(reader.result || '') });
            reader.onerror = () => resolve({ kind: 'image', label: file.name || 'image', dataUrl: '' });
            reader.readAsDataURL(file);
          }),
      ),
  ).then((list) => list.filter((a) => a.dataUrl));
}

function ToolCards({ tools }: { tools: ToolCallRecord[] }) {
  if (!tools.length) return null;
  return (
    <div className="tool-list">
      {tools.map((tool, idx) => {
        const status = tool.ok === undefined ? 'running' : tool.ok ? 'ok' : 'failed';
        return (
          <details key={`${tool.id}-${idx}`} className={`tool-card tool-${status}`}>
            <summary>
              <span className="tool-name">🔧 {tool.name}</span>
              <span className={`badge badge-${status === 'ok' ? 'ok' : status === 'failed' ? 'err' : 'warn'}`}>
                {status}
              </span>
              {tool.durationMs !== undefined && <span className="muted small">{tool.durationMs} ms</span>}
            </summary>
            <div className="tool-body">
              <div className="tool-label">Arguments</div>
              <pre className="tool-pre">{JSON.stringify(tool.args ?? {}, null, 2)}</pre>
              {tool.result !== undefined && (
                <>
                  <div className="tool-label">Result</div>
                  <pre className="tool-pre">{tool.result}</pre>
                </>
              )}
            </div>
          </details>
        );
      })}
    </div>
  );
}

function MessageAttachments({ message }: { message: ChatMessage }) {
  if (!message.attachments || !message.attachments.length) return null;
  return (
    <div className="msg-attachments">
      {message.attachments.map((att, idx) => {
        if (att.kind === 'image') {
          const src = att.path ? assetUrl(att.path) : '';
          return (
            <a key={idx} className="msg-image" href={src} target="_blank" rel="noreferrer">
              <img src={src} alt={att.label} />
            </a>
          );
        }
        return (
          <span key={idx} className="chip" title={(att.text || '').slice(0, 600)}>
            {att.kind === 'page' ? '🌐' : '📄'} {att.label}
          </span>
        );
      })}
    </div>
  );
}

export function ChatView(props: Props) {
  const {
    thread,
    streaming,
    running,
    catalog,
    catalogLoading,
    modelKey,
    onModelChange,
    onRefreshCatalog,
    attachments,
    setAttachments,
    onSend,
    onStop,
    onExport,
    sendError,
    projectName,
  } = props;
  const [input, setInput] = useState('');
  const [recording, setRecording] = useState(false);
  const [voiceNote, setVoiceNote] = useState('');
  const [sending, setSending] = useState(false);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const baseTextRef = useRef('');
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [thread?.id, thread?.messages.length, streaming?.text, streaming?.tools.length]);

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
    };
  }, []);

  const voiceSupported = Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);

  const toggleVoice = () => {
    const Ctor = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Ctor) {
      setVoiceNote('Speech recognition is not available in this runtime.');
      return;
    }
    if (recording) {
      recognitionRef.current?.stop();
      setRecording(false);
      return;
    }
    try {
      const rec = new Ctor();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = navigator.language || 'en-US';
      baseTextRef.current = input;
      rec.onresult = (event) => {
        let finalText = '';
        let interim = '';
        for (let i = 0; i < event.results.length; i++) {
          const result = event.results[i];
          const transcript = result[0]?.transcript || '';
          if (result.isFinal) finalText += transcript;
          else interim += transcript;
        }
        const base = baseTextRef.current;
        const glue = base && (finalText || interim) ? ' ' : '';
        setInput(`${base}${glue}${finalText}${interim}`);
      };
      rec.onerror = (event) => {
        setVoiceNote(`Voice input error: ${event.error || 'unknown'}`);
        setRecording(false);
      };
      rec.onend = () => {
        setRecording(false);
        recognitionRef.current = null;
      };
      recognitionRef.current = rec;
      rec.start();
      setRecording(true);
      setVoiceNote('');
    } catch (err) {
      setVoiceNote(err instanceof Error ? err.message : String(err));
    }
  };

  const addFiles = async (files: File[]) => {
    const imgs = await readImageFiles(files);
    if (imgs.length) setAttachments((prev) => [...prev, ...imgs]);
  };

  const addTextFile = async () => {
    try {
      const picked = await api.app.pickFile();
      if (picked) setAttachments((prev) => [...prev, { kind: 'file', label: picked.label, text: picked.text }]);
    } catch (err) {
      setVoiceNote(err instanceof Error ? err.message : String(err));
    }
  };

  const submit = async () => {
    const text = input.trim();
    if ((!text && !attachments.length) || sending || running) return;
    setSending(true);
    try {
      await onSend(text, attachments, modelKey);
      setInput('');
      setAttachments([]);
    } finally {
      setSending(false);
    }
  };

  const messages = thread?.messages || [];
  const ready = Boolean(modelKey);

  return (
    <div className="chat-view">
      <div className="view-header">
        <div className="view-title">
          <h2>{thread ? thread.title : 'New Chat'}</h2>
          <span className="muted small">{projectName}</span>
        </div>
        <div className="view-actions">
          <ModelPicker
            catalog={catalog}
            value={modelKey}
            onChange={onModelChange}
            loading={catalogLoading}
            onRefresh={onRefreshCatalog}
            compact
          />
          {thread && (
            <>
              <button className="btn btn-ghost btn-sm" onClick={() => void onExport('md')} title="Export thread as Markdown">
                Export MD
              </button>
              <button className="btn btn-ghost btn-sm" onClick={() => void onExport('json')} title="Export thread as JSON">
                JSON
              </button>
            </>
          )}
        </div>
      </div>

      {sendError && <div className="banner banner-err">{sendError}</div>}
      {!ready && (
        <div className="banner banner-warn">
          No model selected. Start Ollama (then refresh the catalog) or add a provider in Settings → Models.
        </div>
      )}

      <div className="messages" ref={scrollRef}>
        {!messages.length && !streaming && (
          <div className="empty-chat">
            <h3>OpenKombai is ready in {projectName}</h3>
            <p className="muted">
              Describe a change, ask a question about the codebase, or attach a screenshot. The agent can read and write
              project files, search the codebase and run shell commands. Everything runs through the model you pick above.
            </p>
            <div className="hint-grid">
              <button
                className="hint-card"
                onClick={() => setInput('Explain the structure of this project and where the main entry points are.')}
              >
                Explain this codebase
              </button>
              <button
                className="hint-card"
                onClick={() => setInput('Find and fix any obvious bugs or type errors in the project.')}
              >
                Find and fix bugs
              </button>
              <button
                className="hint-card"
                onClick={() => setInput('Write tests for the most important module and run them.')}
              >
                Write &amp; run tests
              </button>
            </div>
          </div>
        )}

        {messages.map((msg) => (
          <div key={msg.id} className={`msg msg-${msg.role}`}>
            <div className="msg-head">
              <span className="msg-role">{msg.role === 'user' ? 'You' : 'OpenKombai'}</span>
              {msg.model && <span className="muted small">{modelKeyLabel(msg.model)}</span>}
              <span className="muted small">{formatWhen(msg.createdAt)}</span>
            </div>
            <MessageAttachments message={msg} />
            {msg.content && <Markdown text={msg.content} />}
            {msg.tools && <ToolCards tools={msg.tools} />}
            {msg.error && <div className="msg-error">Error: {msg.error}</div>}
            {msg.stopped && <div className="muted small">Stopped by user.</div>}
          </div>
        ))}

        {streaming && (
          <div className="msg msg-assistant msg-streaming">
            <div className="msg-head">
              <span className="msg-role">OpenKombai</span>
              <span className="muted small">{modelKeyLabel(modelKey)}</span>
              <span className="badge badge-warn">working…</span>
            </div>
            {streaming.tools.length > 0 && <ToolCards tools={streaming.tools} />}
            {streaming.text ? <Markdown text={streaming.text} /> : <div className="typing">Thinking…</div>}
          </div>
        )}
      </div>

      <div
        className="composer"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          void addFiles(Array.from(e.dataTransfer.files || []));
        }}
      >
        {attachments.length > 0 && (
          <div className="composer-attachments">
            {attachments.map((att, idx) => (
              <span key={idx} className="chip chip-removable">
                {att.kind === 'image' && att.dataUrl ? (
                  <img className="chip-thumb" src={att.dataUrl} alt={att.label} />
                ) : (
                  <span>{att.kind === 'page' ? '🌐' : '📄'}</span>
                )}
                {att.label}
                <button
                  className="chip-x"
                  onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== idx))}
                  title="Remove attachment"
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        )}
        <textarea
          className="composer-input"
          placeholder={
            ready
              ? `Message OpenKombai — working in ${projectName}. Enter to send, Shift+Enter for a new line. Paste images directly.`
              : 'Select a model first…'
          }
          value={input}
          rows={3}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void submit();
            }
          }}
          onPaste={(e) => {
            const files = Array.from(e.clipboardData.files || []);
            if (files.some((f) => f.type.startsWith('image/'))) {
              e.preventDefault();
              void addFiles(files);
            }
          }}
        />
        <div className="composer-row">
          <div className="composer-tools">
            <input
              ref={imageInputRef}
              type="file"
              accept="image/*"
              multiple
              hidden
              onChange={(e) => {
                void addFiles(Array.from(e.target.files || []));
                e.target.value = '';
              }}
            />
            <button className="btn btn-ghost btn-sm" onClick={() => imageInputRef.current?.click()} title="Attach images">
              🖼 Image
            </button>
            <button className="btn btn-ghost btn-sm" onClick={() => void addTextFile()} title="Attach a text file">
              📄 File
            </button>
            <button
              className={`btn btn-sm ${recording ? 'btn-danger' : 'btn-ghost'}`}
              onClick={toggleVoice}
              disabled={!voiceSupported}
              title={voiceSupported ? 'Voice input (Web Speech API)' : 'Speech recognition unavailable'}
            >
              {recording ? '● Stop voice' : '🎤 Voice'}
            </button>
            {voiceNote && <span className="muted small">{voiceNote}</span>}
          </div>
          <div className="composer-send">
            {running || streaming ? (
              <button className="btn btn-danger" onClick={onStop}>
                Stop
              </button>
            ) : (
              <button
                className="btn btn-primary"
                onClick={() => void submit()}
                disabled={sending || (!input.trim() && !attachments.length) || !ready}
              >
                {sending ? 'Sending…' : 'Send'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
