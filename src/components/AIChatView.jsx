import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  MessageSquare,
  Plus,
  Send,
  Sparkles,
  Trash2,
  TrendingUp,
  Mail,
  FileText,
  Megaphone,
  Mic,
  Square,
  Volume2,
  VolumeX,
  Paperclip,
  X,
  Image as ImageIcon,
  FileSpreadsheet,
} from 'lucide-react';
import { api } from '../api';
import { GlowingOrb } from './GlowingOrb';

const QUICK_PROMPTS = [
  {
    icon: Mail,
    label: "Today's Important Emails",
    prompt: "Maya, aaj ke important emails batao aur kitne promotional/unnecessary emails delete karne layak hain?",
  },
  {
    icon: Megaphone,
    label: 'Create AI Ad Campaign',
    prompt:
      'Maya, Toronto se India flights ke liye ek naya Meta AI ad campaign draft banao (budget 20 CAD/day). Main poster attach kar raha hoon.',
  },
  {
    icon: FileText,
    label: 'Create PDF Invoice',
    prompt:
      'Maya, Harpreet Singh ke liye Toronto to Delhi flight ticket (1450 CAD) ka PDF invoice banao aur email/WhatsApp delivery options do.',
  },
  {
    icon: TrendingUp,
    label: 'Summarize Business Today',
    prompt: 'Maya, aaj ka poora Guruji Travel business summary do — leads, Meta Ads, Gmail, Calendar aur Google tasks.',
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
            <code key={j} className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-xs">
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
              className="text-lime-300 underline hover:text-lime-200 break-all"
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
              className="text-lime-300 underline hover:text-lime-200 break-all"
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
          <span className="mt-2 w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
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

  const groupedSessions = useMemo(() => groupSessions(sessions), [sessions]);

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
      const isTextLike =
        file.type.startsWith('text/') ||
        /\.(txt|csv|json|md)$/i.test(file.name);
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
              className="inline-flex items-center gap-2 pl-2 pr-2.5 py-1 rounded-xl bg-emerald-500/10 border border-emerald-400/25 text-xs text-emerald-100"
            >
              {isImg ? (
                <img src={att.dataUrl} alt={att.name} className="w-6 h-6 rounded object-cover" />
              ) : isSheet ? (
                <FileSpreadsheet className="w-4 h-4 text-lime-300" />
              ) : (
                <FileText className="w-4 h-4 text-emerald-300" />
              )}
              <span className="max-w-[160px] truncate">{att.name}</span>
              <button
                type="button"
                onClick={() => removeAttachment(att.id)}
                className="text-zinc-400 hover:text-rose-300 cursor-pointer"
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
  const orbActive = sending || recording || transcribing || speaking;

  return (
    <div className="grid grid-cols-1 xl:grid-cols-[1fr_310px] gap-4 h-[calc(100vh-116px)] min-h-[620px]">
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept={ACCEPTED_FILE_TYPES}
        onChange={handleFileSelect}
        className="hidden"
      />

      {/* Center Main AI Canvas */}
      <section className="glass-panel rounded-[26px] relative overflow-hidden flex flex-col">
        <div className="pointer-events-none absolute -top-24 -left-16 w-96 h-96 rounded-full bg-emerald-500/12 blur-[100px]" />
        <div className="pointer-events-none absolute bottom-0 right-10 w-80 h-80 rounded-full bg-lime-400/8 blur-[100px]" />

        {/* Top Header Inside Chat Panel */}
        <div className="relative z-10 flex items-center justify-between px-6 pt-5 pb-3">
          <div className="inline-flex items-center gap-2.5 pl-2 pr-4 py-1.5 rounded-full bg-[#09120C]/90 border border-emerald-400/25 shadow-[0_0_20px_rgba(34,197,94,0.12)]">
            <GlowingOrb size="sm" thinking={orbActive} />
            <span className="text-xs font-semibold text-white tracking-wide">MAYA</span>
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-400/20">
              JARVIS Command AI
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                if (speaking) stopSpeaking();
                setVoiceMode((v) => !v);
              }}
              title={voiceMode ? 'Voice Reply ON (click to mute)' : 'Voice Reply OFF (click to enable)'}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-medium border transition cursor-pointer ${
                voiceMode
                  ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
                  : 'bg-white/[0.03] border-white/[0.08] text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {voiceMode ? <Volume2 className="w-3.5 h-3.5 text-lime-300" /> : <VolumeX className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{speaking ? 'Speaking...' : voiceMode ? 'Voice On' : 'Voice Off'}</span>
            </button>

            <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/[0.03] border border-white/[0.06]">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-lime-400" />
              </span>
              <div className="flex items-end gap-[2.5px] h-3">
                <span className="w-[2.5px] h-1.5 rounded-full bg-emerald-400 signal-bar-1 origin-bottom" />
                <span className="w-[2.5px] h-3 rounded-full bg-lime-300 signal-bar-2 origin-bottom" />
                <span className="w-[2.5px] h-2 rounded-full bg-emerald-400 signal-bar-3 origin-bottom" />
              </div>
            </div>
          </div>
        </div>

        {/* Messages or Welcome State */}
        {isEmpty ? (
          <div className="relative z-10 flex-1 flex flex-col items-center justify-center px-6 pb-8">
            <div className="mb-6">
              <GlowingOrb size="lg" thinking={orbActive} />
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-semibold text-white text-center tracking-tight">
              {getGreeting()}, Pankaj Ji!
            </h1>
            <p className="text-sm sm:text-base text-zinc-400 mt-1.5 text-center max-w-lg">
              Manage Google Workspace, create AI Ad Campaigns (attach JPG/PNG posters), generate &amp; send PDF Invoices, or upload Documents &amp; Spreadsheets right here.
            </p>

            {/* Centered Luxury Prompt Box */}
            <div className="w-full max-w-2xl mt-7 rounded-2xl bg-[#09100C]/90 border border-white/[0.09] p-4 shadow-[0_20px_50px_-20px_rgba(0,0,0,0.9)] focus-within:border-emerald-400/40 transition">
              {renderAttachmentChips()}
              <div className="flex items-start gap-2.5">
                <Sparkles className="w-4 h-4 text-lime-300 mt-1 shrink-0" />
                <textarea
                  rows={3}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder={
                    recording
                      ? 'Listening... tap mic to send to MAYA'
                      : transcribing
                      ? 'Understanding your voice...'
                      : 'Ask MAYA, attach a poster/PDF/sheet, create an invoice, or check Google Workspace...'
                  }
                  className="w-full bg-transparent text-sm text-zinc-100 placeholder-zinc-500 resize-none focus:outline-none"
                />
              </div>

              <div className="flex items-end justify-between gap-3 mt-4 pt-3 border-t border-white/[0.06]">
                <div className="flex flex-wrap items-center gap-2 flex-1">
                  {QUICK_PROMPTS.map((q) => {
                    const Icon = q.icon;
                    return (
                      <button
                        key={q.label}
                        type="button"
                        onClick={() => handleSend(q.prompt)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/[0.03] hover:bg-emerald-500/15 border border-white/[0.08] hover:border-emerald-400/35 text-xs text-zinc-300 hover:text-emerald-200 transition cursor-pointer"
                      >
                        <Icon className="w-3.5 h-3.5 text-emerald-400" />
                        {q.label}
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={sending}
                    title="Attach Image (JPG/PNG), PDF, Doc, or Spreadsheet"
                    className="w-10 h-10 rounded-full flex items-center justify-center border bg-white/[0.04] border-white/[0.1] text-zinc-300 hover:text-lime-300 hover:border-emerald-400/40 transition cursor-pointer"
                  >
                    <Paperclip className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={toggleRecording}
                    disabled={sending || transcribing}
                    title={recording ? 'Stop & send voice' : 'Talk to MAYA'}
                    className={`w-10 h-10 rounded-full flex items-center justify-center border transition cursor-pointer ${
                      recording
                        ? 'bg-rose-500/20 border-rose-400 text-rose-300 animate-pulse shadow-[0_0_24px_rgba(244,63,94,0.45)]'
                        : 'bg-white/[0.04] border-white/[0.1] text-zinc-300 hover:text-lime-300 hover:border-emerald-400/40'
                    }`}
                  >
                    {recording ? <Square className="w-4 h-4 fill-current" /> : <Mic className="w-4 h-4" />}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleSend()}
                    disabled={(!input.trim() && attachments.length === 0) || sending}
                    className="w-10 h-10 rounded-full bg-gradient-to-br from-lime-400 to-emerald-500 text-zinc-950 flex items-center justify-center shadow-[0_0_24px_rgba(74,222,128,0.45)] hover:brightness-110 disabled:opacity-40 transition cursor-pointer"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>

            {error && (
              <div className="mt-4 px-4 py-2 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300">
                {error}
              </div>
            )}
          </div>
        ) : (
          <>
            <div ref={scrollRef} className="relative z-10 flex-1 overflow-y-auto px-6 py-4 space-y-5">
              {messages.map((msg) => {
                const isUser = msg.role === 'user';
                return (
                  <div key={msg.id} className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
                    <div
                      className={`group relative max-w-[85%] sm:max-w-[78%] rounded-2xl px-4 py-3 text-sm ${
                        isUser
                          ? 'bg-emerald-500/15 border border-emerald-400/30 text-white'
                          : 'bg-[#0C1510]/90 border border-white/[0.08] text-zinc-200'
                      }`}
                    >
                      <div className="space-y-1">{renderFormattedText(msg.content)}</div>
                      {!isUser && Array.isArray(msg.actions_json) && msg.actions_json.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 mt-2.5 pt-2 border-t border-white/[0.06]">
                          {msg.actions_json.map((a, idx) => (
                            <span
                              key={idx}
                              className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-400/20 text-emerald-300"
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
                          title="Listen to MAYA"
                          className="mt-2 inline-flex items-center gap-1 text-[11px] text-zinc-500 hover:text-lime-300 transition cursor-pointer"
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
                  <div className="inline-flex items-center gap-3 px-4 py-3 rounded-2xl bg-[#0C1510]/90 border border-emerald-400/20">
                    <GlowingOrb size="sm" thinking />
                    <div className="flex items-end gap-[3px] h-3.5">
                      <span className="w-[3px] h-2 rounded-full bg-emerald-400 signal-bar-1 origin-bottom" />
                      <span className="w-[3px] h-3.5 rounded-full bg-lime-300 signal-bar-2 origin-bottom" />
                      <span className="w-[3px] h-2.5 rounded-full bg-emerald-400 signal-bar-3 origin-bottom" />
                      <span className="w-[3px] h-3 rounded-full bg-lime-400 signal-bar-4 origin-bottom" />
                    </div>
                  </div>
                </div>
              )}

              {error && (
                <div className="px-4 py-2.5 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300">
                  {error}
                </div>
              )}
            </div>

            {/* Bottom Docked Input Bar */}
            <div className="relative z-10 p-4 border-t border-white/[0.06] bg-[#070C09]/80">
              {renderAttachmentChips()}
              <div className="flex items-end gap-2.5 rounded-2xl bg-[#0B120E] border border-white/[0.09] px-4 py-2.5 focus-within:border-emerald-400/40 transition">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={sending}
                  title="Attach Image, PDF, Doc, or Spreadsheet"
                  className="w-9 h-9 rounded-full flex items-center justify-center border bg-white/[0.04] border-white/[0.1] text-zinc-300 hover:text-lime-300 hover:border-emerald-400/40 transition cursor-pointer shrink-0"
                >
                  <Paperclip className="w-4 h-4" />
                </button>
                <textarea
                  rows={1}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder={
                    recording
                      ? 'Listening... tap mic to send'
                      : transcribing
                      ? 'Transcribing...'
                      : 'Ask MAYA, attach a poster/PDF/sheet, or tap mic...'
                  }
                  className="flex-1 bg-transparent text-sm text-zinc-100 placeholder-zinc-500 resize-none focus:outline-none py-1.5 max-h-32"
                />
                <button
                  type="button"
                  onClick={toggleRecording}
                  disabled={sending || transcribing}
                  title={recording ? 'Stop & send voice' : 'Talk to MAYA'}
                  className={`w-9 h-9 rounded-full flex items-center justify-center border transition cursor-pointer shrink-0 ${
                    recording
                      ? 'bg-rose-500/20 border-rose-400 text-rose-300 animate-pulse'
                      : 'bg-white/[0.04] border-white/[0.1] text-zinc-300 hover:text-lime-300 hover:border-emerald-400/40'
                  }`}
                >
                  {recording ? <Square className="w-3.5 h-3.5 fill-current" /> : <Mic className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  onClick={() => handleSend()}
                  disabled={(!input.trim() && attachments.length === 0) || sending}
                  className="w-9 h-9 rounded-full bg-gradient-to-br from-lime-400 to-emerald-500 text-zinc-950 flex items-center justify-center shadow-[0_0_20px_rgba(74,222,128,0.4)] hover:brightness-110 disabled:opacity-40 transition cursor-pointer shrink-0"
                >
                  <Send className="w-4 h-4" />
                </button>
              </div>
            </div>
          </>
        )}
      </section>

      {/* Right History Chat Panel */}
      <aside className="glass-panel rounded-[26px] p-5 flex flex-col overflow-hidden">
        <div className="flex items-center justify-between mb-5">
          <h2 className="font-display font-semibold text-base text-white">History Chat</h2>
          <button
            onClick={handleNewChat}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/[0.04] hover:bg-emerald-500/15 border border-white/[0.1] hover:border-emerald-400/40 text-xs font-medium text-zinc-200 transition cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 text-lime-300" />
            New Chat
          </button>
        </div>

        <div className="flex-1 overflow-y-auto space-y-5 pr-1">
          {Object.entries(groupedSessions).map(([groupLabel, items]) => {
            if (items.length === 0) return null;
            return (
              <div key={groupLabel}>
                <div className="text-[11px] font-medium text-zinc-500 uppercase tracking-wider mb-2.5 px-1">
                  {groupLabel}
                </div>
                <div className="space-y-2">
                  {items.map((session) => {
                    const active = activeSessionId === session.id;
                    return (
                      <div
                        key={session.id}
                        onClick={() => setActiveSessionId(session.id)}
                        className={`group flex items-center justify-between gap-2 px-3.5 py-3 rounded-2xl border transition cursor-pointer ${
                          active
                            ? 'emerald-glow-border bg-emerald-950/45 text-white'
                            : 'bg-white/[0.02] border-white/[0.06] text-zinc-300 hover:border-emerald-500/30 hover:bg-white/[0.04]'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <MessageSquare
                            className={`w-4 h-4 shrink-0 ${active ? 'text-lime-300' : 'text-zinc-500'}`}
                          />
                          <span className="text-xs truncate">{session.title}</span>
                        </div>
                        <button
                          onClick={(e) => handleDeleteSession(e, session.id)}
                          title="Delete chat"
                          className="opacity-0 group-hover:opacity-100 text-zinc-500 hover:text-red-400 transition p-1 cursor-pointer"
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

          {sessions.length === 0 && (
            <div className="text-xs text-zinc-500 text-center py-10">
              No saved chats yet. Start talking with MAYA!
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
