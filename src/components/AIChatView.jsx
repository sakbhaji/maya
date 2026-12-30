import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  FileSpreadsheet,
  FileText,
  History,
  MessageSquare,
  Mic,
  Paperclip,
  Plus,
  Search,
  Send,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { api } from '../api';
import { GlowingOrb } from './GlowingOrb';

const QUICK_PROMPTS = [
  {
    label: "Today's business report",
    prompt: "Maya, give me today's Guruji Travel business report — leads, Meta Ads spend, Gmail, and Calendar.",
  },
  {
    label: 'Show hot leads',
    prompt: 'Maya, show me all hot leads in our CRM right now with their route and status.',
  },
  {
    label: 'Meta Ads performance',
    prompt: 'Maya, what is our Facebook & Instagram advertising performance today vs last 7 days?',
  },
  {
    label: 'Pending follow-ups',
    prompt: 'Maya, which customers need follow-ups right now?',
  },
];

const ACCEPTED_FILE_TYPES =
  '.jpg,.jpeg,.png,.webp,.pdf,.doc,.docx,.txt,.csv,.xlsx,.xls,image/*,application/pdf,text/plain,text/csv';

function getGreeting() {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function groupSessions(sessions) {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const sevenDaysAgo = startOfToday - 7 * 86400000;

  const groups = { Today: [], 'Last 7 Days': [], Earlier: [] };
  for (const s of sessions) {
    const ts = new Date(s.updated_at || s.created_at).getTime();
    if (ts >= startOfToday) groups.Today.push(s);
    else if (ts >= sevenDaysAgo) groups['Last 7 Days'].push(s);
    else groups.Earlier.push(s);
  }
  return groups;
}

function renderFormattedText(text, isUser = false) {
  const lines = String(text || '').split('\n');
  return lines.map((line, i) => {
    const trimmed = line.trim();
    if (!trimmed) return <div key={i} className="h-2" />;

    const isBullet = trimmed.startsWith('- ') || trimmed.startsWith('* ');
    const content = isBullet ? trimmed.slice(2) : line;

    const parts = content
      .split(/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\(https?:\/\/[^\s)]+\)|https?:\/\/[^\s)]+)/g)
      .map((part, j) => {
        if (part.startsWith('**') && part.endsWith('**')) {
          return (
            <strong key={j} className={isUser ? 'font-semibold text-white' : 'font-semibold text-[var(--text-primary)]'}>
              {part.slice(2, -2)}
            </strong>
          );
        }
        if (part.startsWith('`') && part.endsWith('`')) {
          return (
            <code
              key={j}
              className={`px-1.5 py-0.5 rounded text-[12px] ${
                isUser ? 'bg-white/20 text-white' : 'bg-[var(--bg-subtle)] text-[var(--text-primary)]'
              }`}
            >
              {part.slice(1, -1)}
            </code>
          );
        }
        const mdLink = part.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/);
        if (mdLink) {
          return (
            <a
              key={j}
              href={mdLink[2]}
              target="_blank"
              rel="noreferrer"
              className={`underline break-all ${isUser ? 'text-white' : 'text-[var(--accent)]'}`}
            >
              {mdLink[1]}
            </a>
          );
        }
        if (/^https?:\/\/[^\s)]+$/.test(part)) {
          return (
            <a
              key={j}
              href={part}
              target="_blank"
              rel="noreferrer"
              className={`underline break-all ${isUser ? 'text-white' : 'text-[var(--accent)]'}`}
            >
              {part}
            </a>
          );
        }
        return <React.Fragment key={j}>{part}</React.Fragment>;
      });

    if (isBullet) {
      return (
        <div key={i} className="flex items-start gap-2 pl-1 my-1">
          <span
            className={`mt-2 w-1.5 h-1.5 rounded-full shrink-0 ${
              isUser ? 'bg-white/80' : 'bg-[var(--accent)]'
            }`}
          />
          <span className="leading-relaxed">{parts}</span>
        </div>
      );
    }

    return (
      <p key={i} className="leading-relaxed">
        {parts}
      </p>
    );
  });
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
    reader.readAsDataURL(file);
  });
}

function readFileAsText(file) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || '').slice(0, 8000));
    reader.onerror = () => resolve('');
    reader.readAsText(file);
  });
}

export function AIChatView({ initialPrompt, onConsumeInitialPrompt, onDataMutated }) {
  const [sessions, setSessions] = useState([]);
  const [sessionSearch, setSessionSearch] = useState('');
  const [showHistory, setShowHistory] = useState(true);
  const [activeSessionId, setActiveSessionId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  // Talking AI (Deepgram Mic + ElevenLabs Voice Reply)
  const [voiceMode, setVoiceMode] = useState(true);
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [speaking, setSpeaking] = useState(false);

  const scrollRef = useRef(null);
  const fileInputRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const audioChunksRef = useRef([]);
  const audioPlayerRef = useRef(null);

  const loadSessions = async () => {
    try {
      const data = await api.getChatSessions();
      setSessions(data);
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    loadSessions();
    return () => {
      if (audioPlayerRef.current) audioPlayerRef.current.pause();
    };
  }, []);

  useEffect(() => {
    if (initialPrompt) {
      setActiveSessionId(null);
      setMessages([]);
      setInput(initialPrompt);
      onConsumeInitialPrompt?.();
    }
  }, [initialPrompt, onConsumeInitialPrompt]);

  useEffect(() => {
    if (!activeSessionId) return;
    api
      .getChatMessages(activeSessionId)
      .then((rows) => setMessages(rows))
      .catch((err) => setError(err.message));
  }, [activeSessionId]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, sending]);

  const filteredSessions = useMemo(() => {
    const q = sessionSearch.trim().toLowerCase();
    if (!q) return sessions;
    return sessions.filter((s) => String(s.title || '').toLowerCase().includes(q));
  }, [sessions, sessionSearch]);

  const groupedSessions = useMemo(() => groupSessions(filteredSessions), [filteredSessions]);

  const stopSpeaking = () => {
    if (audioPlayerRef.current) {
      audioPlayerRef.current.pause();
      audioPlayerRef.current.currentTime = 0;
      audioPlayerRef.current = null;
    }
    setSpeaking(false);
  };

  const playVoiceReply = async (text) => {
    try {
      stopSpeaking();
      setSpeaking(true);
      const audioBlob = await api.speakText(text);
      const url = URL.createObjectURL(audioBlob);
      const audio = new Audio(url);
      audioPlayerRef.current = audio;
      audio.onended = () => {
        URL.revokeObjectURL(url);
        setSpeaking(false);
      };
      audio.onerror = () => {
        URL.revokeObjectURL(url);
        setSpeaking(false);
      };
      await audio.play();
    } catch (err) {
      setSpeaking(false);
      if (!err.message.includes('not configured')) {
        setError(err.message);
      }
    }
  };

  const handleFileSelect = async (e) => {
    const files = Array.from(e.target.files || []).slice(0, 4);
    e.target.value = '';
    if (files.length === 0) return;
    setError('');

    const processed = [];
    for (const file of files) {
      if (file.size > 8 * 1024 * 1024) {
        setError(`"${file.name}" is larger than 8 MB. Please upload a smaller file.`);
        continue;
      }
      const isTextLike = file.type.startsWith('text/') || /\.(txt|csv|json|md)$/i.test(file.name);
      const dataUrl = await readFileAsDataUrl(file);
      const textContent = isTextLike ? await readFileAsText(file) : '';
      processed.push({
        id: `${file.name}-${Date.now()}-${Math.random()}`,
        name: file.name,
        mimeType: file.type || 'application/octet-stream',
        size: file.size,
        dataUrl,
        textContent,
      });
    }
    setAttachments((prev) => [...prev, ...processed].slice(0, 5));
  };

  const removeAttachment = (id) => {
    setAttachments((prev) => prev.filter((a) => a.id !== id));
  };

  const toggleRecording = async () => {
    if (recording) {
      mediaRecorderRef.current?.stop();
      setRecording(false);
      return;
    }

    try {
      stopSpeaking();
      setError('');
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : '';

      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      audioChunksRef.current = [];

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size < 400) return;

        setTranscribing(true);
        try {
          const transcript = await api.transcribeAudio(blob);
          if (transcript) {
            await handleSend(transcript, true);
          } else {
            setError('Could not hear clearly — please try speaking again.');
          }
        } catch (err) {
          setError(err.message);
        } finally {
          setTranscribing(false);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch {
      setError('Microphone permission denied or unavailable.');
    }
  };

  const handleNewChat = () => {
    stopSpeaking();
    setActiveSessionId(null);
    setMessages([]);
    setAttachments([]);
    setError('');
    setInput('');
  };

  const handleDeleteSession = async (e, id) => {
    e.stopPropagation();
    try {
      await api.deleteChatSession(id);
      if (activeSessionId === id) {
        setActiveSessionId(null);
        setMessages([]);
      }
      await loadSessions();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleSend = async (customText, fromVoice = false) => {
    const text = (customText ?? input).trim();
    const currentFiles = [...attachments];
    if ((!text && currentFiles.length === 0) || sending) return;

    stopSpeaking();
    setError('');
    setInput('');
    setAttachments([]);
    setSending(true);

    const previewText =
      (text || 'Please review the attached file(s).') +
      (currentFiles.length > 0 ? `\n\n[Attached: ${currentFiles.map((f) => f.name).join(', ')}]` : '');

    const tempUserMsg = {
      id: `temp-${Date.now()}`,
      role: 'user',
      content: previewText,
      actions_json: [],
      created_at: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, tempUserMsg]);

    try {
      const payloadAttachments = currentFiles.map(({ name, mimeType, size, dataUrl, textContent }) => ({
        name,
        mimeType,
        size,
        dataUrl,
        textContent,
      }));
      const res = await api.sendChatMessage(activeSessionId, text, payloadAttachments);
      if (!activeSessionId) {
        setActiveSessionId(res.sessionId);
      }
      setMessages((prev) => [
        ...prev.filter((m) => m.id !== tempUserMsg.id),
        res.userMessage,
        res.assistantMessage,
      ]);
      await loadSessions();
      if (res.mutated) {
        onDataMutated?.();
      }
      if ((voiceMode || fromVoice) && res.assistantMessage?.content) {
        playVoiceReply(res.assistantMessage.content);
      }
    } catch (err) {
      setError(err.message);
      setMessages((prev) => prev.filter((m) => m.id !== tempUserMsg.id));
      setInput(text);
      setAttachments(currentFiles);
    } finally {
      setSending(false);
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const renderAttachmentChips = () => {
    if (attachments.length === 0) return null;
    return (
      <div className="flex flex-wrap gap-2 mb-2.5">
        {attachments.map((att) => {
          const isImg = att.mimeType.startsWith('image/');
          const isSheet = /\.(csv|xlsx|xls)$/i.test(att.name);
          return (
            <div
              key={att.id}
              className="inline-flex items-center gap-2 pl-2 pr-2.5 py-1 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)]"
            >
              {isImg ? (
                <img src={att.dataUrl} alt={att.name} className="w-5 h-5 rounded object-cover" />
              ) : isSheet ? (
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <FileText className="w-3.5 h-3.5 text-[var(--accent)]" />
              )}
              <span className="max-w-[160px] truncate">{att.name}</span>
              <button
                type="button"
                onClick={() => removeAttachment(att.id)}
                className="text-[var(--text-muted)] hover:text-red-500 cursor-pointer"
                title="Remove file"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    );
  };

  const isEmpty = messages.length === 0;
  const orbState = recording
    ? 'listening'
    : sending || transcribing
    ? 'thinking'
    : speaking
    ? 'speaking'
    : 'idle';

  const statusText =
    orbState === 'listening'
      ? 'Listening'
      : orbState === 'thinking'
      ? 'Thinking'
      : orbState === 'speaking'
      ? 'Speaking'
      : 'Ready';

  return (
    <div className="flex h-[calc(100vh-52px)] lg:h-screen overflow-hidden">
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept={ACCEPTED_FILE_TYPES}
        onChange={handleFileSelect}
        className="hidden"
      />

      {/* Main Serene Maya Workspace */}
      <section className="flex-1 flex flex-col min-w-0">
        {/* Minimal Window Header */}
        <header className="h-14 px-6 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)]/80 backdrop-blur-md flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <GlowingOrb size="sm" state={orbState} />
            <span className="font-display text-[14px] font-semibold text-[var(--text-primary)]">
              Maya
            </span>
            <span className="text-[11px] px-2 py-0.5 rounded-md bg-[var(--bg-subtle)] text-[var(--text-muted)] font-medium">
              {statusText}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {!isEmpty && (
              <button
                type="button"
                onClick={handleNewChat}
                className="mac-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[9px] text-[12px] font-medium cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                New chat
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                if (speaking) stopSpeaking();
                setVoiceMode((v) => !v);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[9px] text-[12px] font-medium border transition cursor-pointer ${
                voiceMode
                  ? 'bg-[var(--accent-soft)] border-transparent text-[var(--accent)]'
                  : 'mac-btn-secondary text-[var(--text-muted)]'
              }`}
            >
              {voiceMode ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{voiceMode ? 'Voice on' : 'Voice off'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowHistory((v) => !v)}
              title="Toggle saved chats"
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[9px] text-[12px] font-medium border transition cursor-pointer ${
                showHistory
                  ? 'bg-[var(--bg-subtle)] border-[var(--border-strong)] text-[var(--text-primary)]'
                  : 'mac-btn-secondary text-[var(--text-secondary)]'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">History</span>
            </button>
          </div>
        </header>

        {/* Empty Home State vs Active Conversation */}
        {isEmpty ? (
          <div className="flex-1 flex flex-col items-center justify-center px-5 pb-12 overflow-y-auto">
            <button
              type="button"
              onClick={toggleRecording}
              title={recording ? 'Stop listening' : 'Speak to Maya'}
              className="mb-6 focus:outline-none cursor-pointer"
            >
              <GlowingOrb size="xl" state={orbState} />
            </button>

            <h1 className="font-display text-2xl sm:text-[32px] font-semibold text-[var(--text-primary)] text-center tracking-tight">
              {getGreeting()}, Pankaj Ji
            </h1>
            <p className="text-[14px] text-[var(--text-muted)] mt-2 text-center max-w-md">
              Ask about today&apos;s leads, Meta Ads, invoices, or any past conversation.
            </p>

            {/* Spotlight-style Command Box */}
            <div className="w-full max-w-[660px] mt-8 mac-surface-elevated rounded-[18px] p-4">
              {renderAttachmentChips()}
              <textarea
                rows={2}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={
                  recording
                    ? 'Listening... tap mic to send'
                    : transcribing
                    ? 'Transcribing voice...'
                    : 'Ask Maya anything...'
                }
                className="w-full bg-transparent text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] resize-none focus:outline-none"
              />

              <div className="flex items-center justify-between gap-3 mt-3 pt-3 border-t border-[var(--border-hairline)]">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={sending}
                  title="Attach file"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[8px] text-[12px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] transition cursor-pointer"
                >
                  <Paperclip className="w-3.5 h-3.5" />
                  <span>Attach</span>
                </button>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={toggleRecording}
                    disabled={sending || transcribing}
                    title={recording ? 'Stop & send' : 'Voice input'}
                    className={`w-9 h-9 rounded-full flex items-center justify-center border transition cursor-pointer ${
                      recording
                        ? 'bg-red-500 border-red-500 text-white animate-pulse'
                        : 'mac-btn-secondary text-[var(--text-secondary)]'
                    }`}
                  >
                    {recording ? <Square className="w-3.5 h-3.5 fill-current" /> : <Mic className="w-4 h-4" />}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleSend()}
                    disabled={(!input.trim() && attachments.length === 0) || sending}
                    className="mac-btn-primary w-9 h-9 rounded-full flex items-center justify-center disabled:opacity-35 cursor-pointer"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>

            {/* 4 Clean Understated Suggestions */}
            <div className="flex flex-wrap items-center justify-center gap-2 mt-5 max-w-[660px]">
              {QUICK_PROMPTS.map((q) => (
                <button
                  key={q.label}
                  type="button"
                  onClick={() => handleSend(q.prompt)}
                  className="mac-btn-secondary px-3.5 py-1.5 rounded-full text-[12.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  {q.label}
                </button>
              ))}
            </div>

            {error && (
              <div className="mt-4 px-4 py-2 rounded-lg bg-red-500/10 text-xs text-red-600">
                {error}
              </div>
            )}
          </div>
        ) : (
          <>
            <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 sm:px-8 py-6">
              <div className="max-w-[780px] mx-auto space-y-5">
                {messages.map((msg) => {
                  const isUser = msg.role === 'user';
                  return (
                    <div key={msg.id} className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
                      <div
                        className={`max-w-[85%] sm:max-w-[78%] rounded-[16px] px-4 py-3 text-[13.5px] ${
                          isUser
                            ? 'bg-[var(--accent)] text-white preserve-white'
                            : 'mac-surface text-[var(--text-primary)]'
                        }`}
                      >
                        <div className="space-y-1">{renderFormattedText(msg.content, isUser)}</div>
                        {!isUser && Array.isArray(msg.actions_json) && msg.actions_json.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 mt-3 pt-2.5 border-t border-[var(--border-hairline)]">
                            {msg.actions_json.map((a, idx) => (
                              <span
                                key={idx}
                                className="text-[11px] px-2 py-0.5 rounded-md bg-[var(--bg-subtle)] text-[var(--text-secondary)]"
                              >
                                {a.summary || a.tool}
                              </span>
                            ))}
                          </div>
                        )}
                        {!isUser && (
                          <button
                            type="button"
                            onClick={() => (speaking ? stopSpeaking() : playVoiceReply(msg.content))}
                            className="mt-2 inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)] hover:text-[var(--accent)] transition cursor-pointer"
                          >
                            <Volume2 className="w-3.5 h-3.5" />
                            <span>Listen</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}

                {(sending || transcribing) && (
                  <div className="flex justify-start">
                    <div className="mac-surface inline-flex items-center gap-2.5 px-4 py-2.5 rounded-[14px]">
                      <GlowingOrb size="sm" state="thinking" />
                      <span className="text-[12.5px] text-[var(--text-muted)]">Thinking...</span>
                    </div>
                  </div>
                )}

                {error && (
                  <div className="px-4 py-2.5 rounded-lg bg-red-500/10 text-xs text-red-600">
                    {error}
                  </div>
                )}
              </div>
            </div>

            {/* Bottom Composer */}
            <div className="px-4 sm:px-8 py-4 border-t border-[var(--border-hairline)] bg-[var(--bg-surface)]/80 backdrop-blur-md">
              <div className="max-w-[780px] mx-auto">
                {renderAttachmentChips()}
                <div className="mac-input flex items-end gap-2 rounded-[14px] px-3 py-2">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={sending}
                    title="Attach file"
                    className="w-8 h-8 rounded-lg flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition cursor-pointer shrink-0"
                  >
                    <Paperclip className="w-4 h-4" />
                  </button>
                  <textarea
                    rows={1}
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={handleKeyDown}
                    placeholder={recording ? 'Listening...' : 'Message Maya...'}
                    className="flex-1 bg-transparent text-[13.5px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] resize-none focus:outline-none py-1 max-h-32"
                  />
                  <button
                    type="button"
                    onClick={toggleRecording}
                    disabled={sending || transcribing}
                    title={recording ? 'Stop & send' : 'Voice input'}
                    className={`w-8 h-8 rounded-full flex items-center justify-center transition cursor-pointer shrink-0 ${
                      recording
                        ? 'bg-red-500 text-white animate-pulse'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
                    }`}
                  >
                    {recording ? <Square className="w-3.5 h-3.5 fill-current" /> : <Mic className="w-4 h-4" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSend()}
                    disabled={(!input.trim() && attachments.length === 0) || sending}
                    className="mac-btn-primary w-8 h-8 rounded-full flex items-center justify-center disabled:opacity-35 cursor-pointer shrink-0"
                  >
                    <Send className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          </>
        )}
      </section>

      {/* Collapsible Saved Chats Drawer */}
      {showHistory && (
        <aside className="hidden xl:flex w-[272px] shrink-0 border-l border-[var(--border-hairline)] bg-[var(--bg-sidebar)] flex-col">
          <div className="h-14 px-4 border-b border-[var(--border-hairline)] flex items-center justify-between">
            <div>
              <h2 className="font-display text-[13px] font-semibold text-[var(--text-primary)]">
                Saved Chats
              </h2>
              <p className="text-[10.5px] text-[var(--text-muted)]">Stored in Maya memory</p>
            </div>
            <button
              onClick={handleNewChat}
              className="mac-btn-secondary p-1.5 rounded-[8px] cursor-pointer"
              title="New chat"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="p-3 border-b border-[var(--border-hairline)]">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={sessionSearch}
                onChange={(e) => setSessionSearch(e.target.value)}
                placeholder="Search chats..."
                className="mac-input w-full rounded-[9px] pl-8 pr-3 py-1.5 text-[12px]"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-2.5 space-y-4">
            {Object.entries(groupedSessions).map(([groupLabel, items]) => {
              if (items.length === 0) return null;
              return (
                <div key={groupLabel}>
                  <div className="text-[10px] font-semibold text-[var(--text-muted)] uppercase tracking-wider mb-1.5 px-2">
                    {groupLabel}
                  </div>
                  <div className="space-y-0.5">
                    {items.map((session) => {
                      const active = activeSessionId === session.id;
                      return (
                        <div
                          key={session.id}
                          onClick={() => setActiveSessionId(session.id)}
                          className={`group flex items-center justify-between gap-2 px-2.5 py-2 rounded-[9px] transition cursor-pointer ${
                            active
                              ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-medium'
                              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <MessageSquare className="w-3.5 h-3.5 shrink-0 opacity-70" />
                            <span className="text-[12.5px] truncate">{session.title}</span>
                          </div>
                          <button
                            onClick={(e) => handleDeleteSession(e, session.id)}
                            title="Delete chat"
                            className="opacity-0 group-hover:opacity-100 text-[var(--text-muted)] hover:text-red-500 transition p-0.5 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}

            {filteredSessions.length === 0 && (
              <div className="text-[12px] text-[var(--text-muted)] text-center py-8">
                {sessionSearch ? 'No matching chats.' : 'No saved chats yet.'}
              </div>
            )}
          </div>
        </aside>
      )}
    </div>
  );
}
