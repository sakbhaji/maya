import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarClock,
  FileSpreadsheet,
  FileText,
  Flame,
  Megaphone,
  MessageSquare,
  Mic,
  Paperclip,
  Plus,
  Search,
  Send,
  Sparkles,
  Square,
  Trash2,
  TrendingUp,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { api } from '../api';
import { GlowingOrb } from './GlowingOrb';

const QUICK_PROMPTS = [
  {
    icon: TrendingUp,
    label: "Today's Business Report",
    color: 'text-violet-400',
    prompt: "Maya, give me today's Guruji Travel business report — leads, Meta Ads spend, Gmail, and Calendar.",
  },
  {
    icon: Flame,
    label: 'Show Hot Leads',
    color: 'text-pink-400',
    prompt: 'Maya, show me all hot leads in our CRM right now with their route and status.',
  },
  {
    icon: Megaphone,
    label: 'Meta Ads Performance',
    color: 'text-blue-400',
    prompt: 'Maya, what is our Facebook & Instagram advertising performance today vs last 7 days?',
  },
  {
    icon: CalendarClock,
    label: 'Pending Follow-ups',
    color: 'text-emerald-400',
    prompt: 'Maya, which customers need follow-ups right now?',
  },
];

const ACCEPTED_FILE_TYPES =
  '.jpg,.jpeg,.png,.webp,.pdf,.doc,.docx,.txt,.csv,.xlsx,.xls,image/*,application/pdf,text/plain,text/csv';

function getGreeting() {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good Morning';
  if (hour < 17) return 'Good Afternoon';
  return 'Good Evening';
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

function renderFormattedText(text) {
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
            <strong key={j} className="font-semibold text-white">
              {part.slice(2, -2)}
            </strong>
          );
        }
        if (part.startsWith('`') && part.endsWith('`')) {
          return (
            <code key={j} className="px-1.5 py-0.5 rounded bg-violet-500/15 text-violet-300 text-xs">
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
              className="text-blue-400 underline hover:text-blue-300 break-all"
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
              className="text-blue-400 underline hover:text-blue-300 break-all"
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
          <span className="mt-2 w-1.5 h-1.5 rounded-full bg-gradient-to-r from-violet-400 to-emerald-400 shrink-0" />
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
      if (audioPlayerRef.current) {
        audioPlayerRef.current.pause();
      }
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
              className="inline-flex items-center gap-2 pl-2 pr-2.5 py-1 rounded-xl bg-violet-500/15 border border-violet-400/30 text-xs text-violet-200"
            >
              {isImg ? (
                <img src={att.dataUrl} alt={att.name} className="w-6 h-6 rounded object-cover" />
              ) : isSheet ? (
                <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
              ) : (
                <FileText className="w-4 h-4 text-blue-400" />
              )}
              <span className="max-w-[160px] truncate">{att.name}</span>
              <button
                type="button"
                onClick={() => removeAttachment(att.id)}
                className="text-zinc-400 hover:text-rose-400 cursor-pointer"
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
      ? 'Listening...'
      : orbState === 'thinking'
      ? 'Thinking...'
      : orbState === 'speaking'
      ? 'Speaking...'
      : 'Ready';

  return (
    <div className="grid grid-cols-1 xl:grid-cols-[1fr_290px] gap-4 h-[calc(100vh-112px)] min-h-[620px]">
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept={ACCEPTED_FILE_TYPES}
        onChange={handleFileSelect}
        className="hidden"
      />

      {/* Center Minimal Maya Home Canvas */}
      <section className="glass-panel rounded-[26px] relative overflow-hidden flex flex-col">
        <div className="pointer-events-none absolute -top-24 -left-16 w-96 h-96 rounded-full bg-violet-500/15 blur-[110px]" />
        <div className="pointer-events-none absolute bottom-0 right-10 w-80 h-80 rounded-full bg-blue-500/12 blur-[110px]" />

        {/* Clean Top Bar */}
        <div className="relative z-10 flex items-center justify-between px-6 pt-5 pb-3">
          <div className="inline-flex items-center gap-2.5 pl-2 pr-3.5 py-1.5 rounded-full bg-white/[0.04] border border-white/[0.09]">
            <GlowingOrb size="sm" state={orbState} />
            <span className="text-xs font-semibold text-white tracking-wide">MAYA</span>
            <span
              className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${
                orbState === 'listening'
                  ? 'bg-pink-500/20 text-pink-300'
                  : orbState === 'speaking'
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : orbState === 'thinking'
                  ? 'bg-blue-500/20 text-blue-300'
                  : 'bg-violet-500/20 text-violet-300'
              }`}
            >
              {statusText}
            </span>
          </div>

          <button
            type="button"
            onClick={() => {
              if (speaking) stopSpeaking();
              setVoiceMode((v) => !v);
            }}
            title={voiceMode ? 'Voice Reply ON (click to mute)' : 'Voice Reply OFF (click to enable)'}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-medium border transition cursor-pointer ${
              voiceMode
                ? 'bg-violet-500/15 border-violet-400/35 text-violet-300'
                : 'bg-white/[0.04] border-white/[0.09] text-zinc-400 hover:text-white'
            }`}
          >
            {voiceMode ? <Volume2 className="w-3.5 h-3.5 text-emerald-400" /> : <VolumeX className="w-3.5 h-3.5" />}
            <span>{speaking ? 'Speaking' : voiceMode ? 'Voice On' : 'Voice Off'}</span>
          </button>
        </div>

        {/* Welcome Home Screen or Live Chat Thread */}
        {isEmpty ? (
          <div className="relative z-10 flex-1 flex flex-col items-center justify-center px-6 pb-8">
            <button
              type="button"
              onClick={toggleRecording}
              title={recording ? 'Tap to stop listening' : 'Tap Maya Orb to speak'}
              className="mb-5 focus:outline-none cursor-pointer group"
            >
              <GlowingOrb size="xl" state={orbState} />
            </button>

            <h1 className="font-display text-2xl sm:text-4xl font-bold text-white text-center tracking-tight">
              {getGreeting()}, Pankaj Ji
            </h1>
            <p className="text-sm text-zinc-400 mt-2 text-center max-w-md">
              Ask Maya anything about leads, Meta Ads, follow-ups, or past chats — by voice or text.
            </p>

            {/* Minimal Floating Prompt Box */}
            <div className="w-full max-w-2xl mt-7 rounded-3xl bg-white/[0.04] border border-white/[0.1] p-4 shadow-xl focus-within:border-violet-400/50 transition">
              {renderAttachmentChips()}
              <div className="flex items-start gap-2.5">
                <Sparkles className="w-4 h-4 text-violet-400 mt-1 shrink-0" />
                <textarea
                  rows={2}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder={
                    recording
                      ? 'Listening... tap mic to send to Maya'
                      : transcribing
                      ? 'Understanding your voice...'
                      : 'Ask Maya anything...'
                  }
                  className="w-full bg-transparent text-sm text-white placeholder-zinc-500 resize-none focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-between gap-3 mt-3 pt-3 border-t border-white/[0.07]">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={sending}
                    title="Attach image, PDF, or spreadsheet"
                    className="w-9 h-9 rounded-full flex items-center justify-center bg-white/[0.05] border border-white/[0.1] text-zinc-400 hover:text-violet-300 hover:border-violet-400/40 transition cursor-pointer"
                  >
                    <Paperclip className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={toggleRecording}
                    disabled={sending || transcribing}
                    title={recording ? 'Stop & send voice' : 'Talk to Maya'}
                    className={`w-10 h-10 rounded-full flex items-center justify-center border transition cursor-pointer ${
                      recording
                        ? 'bg-pink-500/25 border-pink-400 text-pink-300 animate-pulse shadow-[0_0_24px_rgba(236,72,153,0.5)]'
                        : 'bg-white/[0.05] border-white/[0.1] text-zinc-300 hover:text-pink-300 hover:border-pink-400/40'
                    }`}
                  >
                    {recording ? <Square className="w-4 h-4 fill-current" /> : <Mic className="w-4 h-4" />}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleSend()}
                    disabled={(!input.trim() && attachments.length === 0) || sending}
                    className="w-10 h-10 rounded-full bg-gradient-to-br from-violet-500 via-blue-500 to-emerald-400 text-white preserve-white flex items-center justify-center shadow-[0_8px_24px_-6px_rgba(139,92,246,0.65)] hover:brightness-110 disabled:opacity-40 transition cursor-pointer"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>

            {/* 4 Clean Colour-Coded Quick Command Pills */}
            <div className="flex flex-wrap items-center justify-center gap-2 mt-5 max-w-2xl">
              {QUICK_PROMPTS.map((q) => {
                const Icon = q.icon;
                return (
                  <button
                    key={q.label}
                    type="button"
                    onClick={() => handleSend(q.prompt)}
                    className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-white/[0.035] hover:bg-violet-500/15 border border-white/[0.08] hover:border-violet-400/40 text-xs font-medium text-zinc-300 hover:text-white transition cursor-pointer"
                  >
                    <Icon className={`w-3.5 h-3.5 ${q.color}`} />
                    {q.label}
                  </button>
                );
              })}
            </div>

            {error && (
              <div className="mt-4 px-4 py-2 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-400">
                {error}
              </div>
            )}
          </div>
        ) : (
          <>
            <div ref={scrollRef} className="relative z-10 flex-1 overflow-y-auto px-6 py-4 space-y-4">
              {messages.map((msg) => {
                const isUser = msg.role === 'user';
                return (
                  <div key={msg.id} className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
                    <div
                      className={`group relative max-w-[85%] sm:max-w-[76%] rounded-2xl px-4 py-3 text-sm ${
                        isUser
                          ? 'bg-gradient-to-br from-violet-600/85 to-blue-600/85 text-white preserve-white shadow-md'
                          : 'bg-white/[0.04] border border-white/[0.08] text-zinc-200'
                      }`}
                    >
                      <div className="space-y-1">{renderFormattedText(msg.content)}</div>
                      {!isUser && Array.isArray(msg.actions_json) && msg.actions_json.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 mt-2.5 pt-2 border-t border-white/[0.07]">
                          {msg.actions_json.map((a, idx) => (
                            <span
                              key={idx}
                              className="text-[10px] px-2 py-0.5 rounded-full bg-violet-500/15 border border-violet-400/25 text-violet-300"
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
                          title="Listen to Maya"
                          className="mt-2 inline-flex items-center gap-1 text-[11px] text-zinc-500 hover:text-emerald-400 transition cursor-pointer"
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
                  <div className="inline-flex items-center gap-3 px-4 py-2.5 rounded-2xl bg-white/[0.04] border border-violet-400/25">
                    <GlowingOrb size="sm" state="thinking" />
                    <span className="text-xs text-zinc-400">Maya is thinking...</span>
                  </div>
                </div>
              )}

              {error && (
                <div className="px-4 py-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-400">
                  {error}
                </div>
              )}
            </div>

            {/* Bottom Input Bar */}
            <div className="relative z-10 p-4 border-t border-white/[0.07]">
              {renderAttachmentChips()}
              <div className="flex items-end gap-2.5 rounded-2xl bg-white/[0.04] border border-white/[0.1] px-3.5 py-2 focus-within:border-violet-400/50 transition">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={sending}
                  title="Attach file"
                  className="w-9 h-9 rounded-full flex items-center justify-center text-zinc-400 hover:text-violet-300 transition cursor-pointer shrink-0"
                >
                  <Paperclip className="w-4 h-4" />
                </button>
                <textarea
                  rows={1}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder={recording ? 'Listening...' : 'Ask Maya anything...'}
                  className="flex-1 bg-transparent text-sm text-white placeholder-zinc-500 resize-none focus:outline-none py-1.5 max-h-32"
                />
                <button
                  type="button"
                  onClick={toggleRecording}
                  disabled={sending || transcribing}
                  title={recording ? 'Stop & send' : 'Talk to Maya'}
                  className={`w-9 h-9 rounded-full flex items-center justify-center border transition cursor-pointer shrink-0 ${
                    recording
                      ? 'bg-pink-500/25 border-pink-400 text-pink-300 animate-pulse'
                      : 'bg-white/[0.05] border-white/[0.1] text-zinc-300 hover:text-pink-300'
                  }`}
                >
                  {recording ? <Square className="w-3.5 h-3.5 fill-current" /> : <Mic className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  onClick={() => handleSend()}
                  disabled={(!input.trim() && attachments.length === 0) || sending}
                  className="w-9 h-9 rounded-full bg-gradient-to-br from-violet-500 via-blue-500 to-emerald-400 text-white preserve-white flex items-center justify-center shadow-md hover:brightness-110 disabled:opacity-40 transition cursor-pointer shrink-0"
                >
                  <Send className="w-4 h-4" />
                </button>
              </div>
            </div>
          </>
        )}
      </section>

      {/* Right Saved Chats Sidebar (Persistent in Supabase + Searchable by Maya) */}
      <aside className="glass-panel rounded-[26px] p-4 flex flex-col overflow-hidden">
        <div className="flex items-center justify-between mb-3">
          <div>
            <h2 className="font-display font-semibold text-sm text-white">Saved Chats</h2>
            <p className="text-[10px] text-emerald-400/90 mt-0.5">Auto-saved • Maya remembers</p>
          </div>
          <button
            onClick={handleNewChat}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-gradient-to-r from-violet-500/20 to-blue-500/20 hover:from-violet-500/30 hover:to-blue-500/30 border border-violet-400/35 text-xs font-medium text-white transition cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 text-violet-300" />
            New
          </button>
        </div>

        {/* Search Saved Chats */}
        <div className="relative mb-3">
          <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={sessionSearch}
            onChange={(e) => setSessionSearch(e.target.value)}
            placeholder="Search saved chats..."
            className="w-full rounded-xl bg-white/[0.04] border border-white/[0.08] pl-8 pr-3 py-1.5 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-violet-400/40"
          />
        </div>

        <div className="flex-1 overflow-y-auto space-y-4 pr-0.5">
          {Object.entries(groupedSessions).map(([groupLabel, items]) => {
            if (items.length === 0) return null;
            return (
              <div key={groupLabel}>
                <div className="text-[10px] font-semibold text-zinc-500 uppercase tracking-wider mb-2 px-1">
                  {groupLabel}
                </div>
                <div className="space-y-1.5">
                  {items.map((session) => {
                    const active = activeSessionId === session.id;
                    return (
                      <div
                        key={session.id}
                        onClick={() => setActiveSessionId(session.id)}
                        className={`group flex items-center justify-between gap-2 px-3 py-2.5 rounded-2xl border transition cursor-pointer ${
                          active
                            ? 'accent-glow-border bg-violet-500/15 text-white'
                            : 'bg-white/[0.02] border-white/[0.06] text-zinc-300 hover:border-violet-400/30 hover:bg-white/[0.05]'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <MessageSquare
                            className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-violet-400' : 'text-zinc-500'}`}
                          />
                          <span className="text-xs truncate">{session.title}</span>
                        </div>
                        <button
                          onClick={(e) => handleDeleteSession(e, session.id)}
                          title="Delete chat"
                          className="opacity-0 group-hover:opacity-100 text-zinc-500 hover:text-rose-400 transition p-0.5 cursor-pointer"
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
            <div className="text-xs text-zinc-500 text-center py-8">
              {sessionSearch ? 'No matching chats.' : 'No saved chats yet. Start talking with Maya!'}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
