import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Bot, Loader2, RotateCcw, Send, Sparkles, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { useApp } from '../context/AppContext.jsx';
import { post, errorMessage } from '../lib/api.js';

const ROLE_ASSISTANT = {
  resident: {
    label: 'Resident Assistant',
    greeting: (firstName) =>
      `Hi ${firstName} — I'm your CompostIQ Resident Assistant. Ask me about deposits, share-back estimates, the shop or dry waste.`,
    prompts: [
      'How do I start a deposit?',
      'How does compost share-back work?',
      'How do I list my surplus compost?',
      'What can I drop off as dry waste?',
    ],
  },
  operator: {
    label: 'Operator Assistant',
    greeting: (firstName) =>
      `Hi ${firstName} — I'm your CompostIQ Operator Assistant. Ask me about readings, controls, interlocks, deposit checks or batch inspection and harvest.`,
    prompts: [
      'When should I spray or add dry material?',
      'What happens during emergency stop?',
      'How do I inspect and harvest a batch?',
      'How do I flag a contaminated deposit?',
    ],
  },
  society_admin: {
    label: 'Society Admin Assistant',
    greeting: (firstName) =>
      `Hi ${firstName} — I'm your CompostIQ Society Admin Assistant. Ask me about unit monitoring, residents, inventory, listing approvals or orders.`,
    prompts: [
      'How do I approve a resident listing?',
      'How do I add a household?',
      'What does Unit Monitor show?',
      'How do I update an order status?',
    ],
  },
  buyer: {
    label: 'Buyer Assistant',
    greeting: (firstName) =>
      `Hi ${firstName} — I'm your CompostIQ Buyer Assistant. Ask me about listings, checkout, orders or delivery addresses.`,
    prompts: [
      'How do I place an order?',
      'How does Cash on Delivery work here?',
      'How do I add a delivery address?',
      'Where can I track my orders?',
    ],
  },
  platform_admin: {
    label: 'Platform Admin Assistant',
    greeting: (firstName) =>
      `Hi ${firstName} — I'm your CompostIQ Platform Admin Assistant. Ask me about societies, devices, users, marketplace moderation or system settings.`,
    prompts: [
      'How do I rotate a device key?',
      'How do I add a dry-waste partner?',
      'How do I change a user role?',
      'Where can I export the audit log?',
    ],
  },
};

const MAX_HISTORY = 12;
let nextId = 1;
const makeId = () => `m${Date.now()}_${nextId++}`;

export function AssistantWidget({ pageTitle = '' }) {
  const { user } = useAuth();
  const { publicConfig } = useApp();
  const reduce = useReducedMotion();
  const meta = ROLE_ASSISTANT[user?.role] || ROLE_ASSISTANT.resident;
  const rawFirst = String(user?.name || 'there').split(' ')[0];
  const firstName = user?.role === 'platform_admin' && /^compostiq$/i.test(rawFirst) ? 'Admin' : rawFirst;
  const unavailable = publicConfig.assistantEnabled === false;

  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const listRef = useRef(null);
  const inputRef = useRef(null);
  const launcherRef = useRef(null);

  const greeting = useCallback(() => ({ id: makeId(), role: 'assistant', content: meta.greeting(firstName) }), [meta, firstName]);

  // Fresh role-specific conversation whenever the signed-in account changes.
  useEffect(() => {
    setMessages([greeting()]);
    setInput('');
    setError('');
    setSending(false);
  }, [user?.id, user?.role, greeting]);

  useEffect(() => {
    if (!open) return undefined;
    const timer = setTimeout(() => inputRef.current?.focus(), 90);
    return () => clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') {
        setOpen(false);
        launcherRef.current?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, sending, error, open]);

  const ask = useCallback(
    async (conversation) => {
      if (unavailable) return;
      setSending(true);
      setError('');
      try {
        const history = conversation
          .filter((m) => m.role === 'user' || m.role === 'assistant')
          .slice(-MAX_HISTORY)
          .map(({ role, content }) => ({ role, content }));
        const data = await post('/assistant/chat', { messages: history, page: pageTitle });
        setMessages((prev) => [...prev, { id: makeId(), role: 'assistant', content: data.reply }]);
      } catch (err) {
        setError(errorMessage(err));
      } finally {
        setSending(false);
      }
    },
    [pageTitle, unavailable]
  );

  const send = useCallback(
    (raw) => {
      const text = String(raw ?? input).trim();
      if (!text || sending || unavailable) return;
      const userMsg = { id: makeId(), role: 'user', content: text.slice(0, 2000) };
      const next = [...messages, userMsg];
      setMessages(next);
      setInput('');
      ask(next);
    },
    [input, sending, unavailable, messages, ask]
  );

  const startNewChat = () => {
    if (sending) return;
    setMessages([greeting()]);
    setError('');
    setInput('');
    inputRef.current?.focus();
  };

  const onSubmit = (e) => {
    e.preventDefault();
    send();
  };

  const onKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  };

  const onOpen = () => {
    setOpen((o) => !o);
  };

  if (!user) return null;

  return (
    <>
      <button
        ref={launcherRef}
        type="button"
        onClick={onOpen}
        aria-expanded={open}
        aria-controls="assistant-panel"
        aria-label={open ? `Close ${meta.label}` : `Open ${meta.label}`}
        className="pulse-ring fixed bottom-4 right-4 z-[76] inline-flex items-center gap-2 rounded-full px-4 py-3 text-sm font-semibold text-white shadow-lift transition-all duration-200 hover:-translate-y-0.5 hover:brightness-110 sm:bottom-6 sm:right-6"
        style={{ background: 'linear-gradient(135deg, #1c5a38 0%, #2f8a5a 60%, #2c6b2b 100%)', boxShadow: '0 18px 34px -16px rgba(12, 46, 27, 0.85)' }}
      >
        {open ? <X size={17} aria-hidden="true" /> : <Sparkles size={17} aria-hidden="true" />}
        <span>{open ? 'Close assistant' : 'Ask assistant'}</span>
      </button>

      <AnimatePresence>
        {open ? (
          <motion.section
            id="assistant-panel"
            role="dialog"
            aria-modal="false"
            aria-labelledby="assistant-title"
            className="fixed bottom-20 left-3 right-3 z-[78] flex h-[min(620px,calc(100dvh-6.5rem))] flex-col overflow-hidden rounded-[28px] sm:bottom-24 sm:left-auto sm:right-6 sm:w-[400px]"
            style={{ background: 'var(--surface)', border: '1px solid var(--border)', boxShadow: '0 30px 70px -24px rgba(0,0,0,0.45), var(--shadow)' }}
            initial={reduce ? false : { opacity: 0, y: 16, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduce ? undefined : { opacity: 0, y: 10, scale: 0.98 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          >
            <header className="relative flex items-center gap-2.5 px-4 py-3" style={{ borderBottom: '1px solid var(--border)', background: 'linear-gradient(135deg, var(--surface-2) 0%, color-mix(in srgb, var(--brand-soft) 60%, var(--surface-2)) 100%)' }}>
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-white" style={{ background: 'linear-gradient(135deg, #1f613d, #2f8a5a)', boxShadow: '0 12px 20px -14px rgba(12, 46, 27, 0.85)' }} aria-hidden="true">
                <Bot size={18} />
              </span>
              <div className="min-w-0 flex-1">
                <h2 id="assistant-title" className="h3 truncate text-sm sm:text-base">{meta.label}</h2>
                <p className="truncate text-[11px]" style={{ color: 'var(--muted)' }}>AI guide · {firstName} · {user.society?.name || user.organisation || 'CompostIQ'}</p>
              </div>
              <button type="button" onClick={startNewChat} disabled={sending || messages.length <= 1} className="btn btn-ghost btn-icon" aria-label="Start a new chat" title="New chat">
                <RotateCcw size={16} aria-hidden="true" />
              </button>
              <button type="button" onClick={() => { setOpen(false); launcherRef.current?.focus(); }} className="btn btn-ghost btn-icon" aria-label="Close assistant" title="Close assistant">
                <X size={17} aria-hidden="true" />
              </button>
            </header>

            <div ref={listRef} className="scrollbar-thin min-h-0 flex-1 space-y-3 overflow-y-auto px-3.5 py-4" aria-live="polite" aria-relevant="additions text">
              {messages.map((m) => (
                <motion.div
                  key={m.id}
                  initial={reduce ? false : { opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                  className={`flex ${m.role === 'user' ? 'justify-end' : 'items-start gap-2'}`}
                >
                  {m.role === 'assistant' ? (
                    <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-lg" style={{ background: 'var(--brand-soft)', color: 'var(--brand)' }} aria-hidden="true">
                      <Bot size={15} />
                    </span>
                  ) : null}
                  <div
                    className={`max-w-[86%] whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${m.role === 'user' ? 'rounded-br-md' : 'rounded-tl-md'}`}
                    style={
                      m.role === 'user'
                        ? { background: 'linear-gradient(135deg, var(--brand), #2f8a5a)', color: 'var(--brand-contrast)', boxShadow: '0 10px 18px -14px var(--brand)' }
                        : { background: 'var(--surface-2)', color: 'var(--text)', border: '1px solid var(--border)' }
                    }
                  >
                    {m.content}
                  </div>
                </motion.div>
              ))}

              {messages.length <= 1 && !error ? (
                <div className="pt-1">
                  <p className="eyebrow mb-2">Try asking</p>
                  <div className="flex flex-wrap gap-1.5">
                    {meta.prompts.map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => send(p)}
                        disabled={sending || unavailable}
                        className="rounded-full px-3 py-1.5 text-left text-xs font-medium transition-all duration-200 hover:-translate-y-0.5 hover:!border-[var(--brand)] hover:!text-[var(--brand)] disabled:opacity-50"
                        style={{ border: '1px solid var(--border-strong)', background: 'var(--surface)', color: 'var(--text-2)' }}
                      >
                        {p}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              {sending ? (
                <div className="flex items-start gap-2" role="status" aria-live="polite">
                  <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-lg" style={{ background: 'var(--brand-soft)', color: 'var(--brand)' }} aria-hidden="true">
                    <Bot size={15} />
                  </span>
                  <div className="inline-flex items-center gap-2 rounded-2xl rounded-tl-md px-3.5 py-2.5 text-sm" style={{ background: 'var(--surface-2)', color: 'var(--muted)', border: '1px solid var(--border)' }}>
                    <Loader2 size={14} className="animate-spin" aria-hidden="true" /> Thinking…
                  </div>
                </div>
              ) : null}

              {error ? (
                <div role="alert" className="rounded-xl px-3 py-2 text-xs" style={{ background: 'var(--danger-soft)', color: 'var(--danger)', border: '1px solid color-mix(in srgb, var(--danger) 28%, transparent)' }}>
                  <p>{error}</p>
                  <button type="button" onClick={() => ask(messages)} disabled={sending} className="mt-1.5 font-semibold underline">
                    Try again
                  </button>
                </div>
              ) : null}
            </div>

            {unavailable ? (
              <p className="px-4 py-3 text-xs" style={{ borderTop: '1px solid var(--border)', background: 'var(--warn-soft)', color: 'var(--warn)' }}>
                The assistant is not configured on this server. Ask an administrator to set the assistant key.
              </p>
            ) : (
              <>
                <form onSubmit={onSubmit} className="flex items-end gap-2 px-3 pb-2 pt-2.5" style={{ borderTop: '1px solid var(--border)' }}>
                  <label htmlFor="assistant-input" className="sr-only">Ask the assistant</label>
                  <textarea
                    id="assistant-input"
                    ref={inputRef}
                    rows={1}
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={onKeyDown}
                    maxLength={1500}
                    placeholder={`Ask your ${meta.label.replace(' Assistant', '').toLowerCase()} assistant…`}
                    className="input max-h-28 min-h-[42px] flex-1 resize-none !py-2.5 text-sm"
                  />
                  <button
                    type="submit"
                    className="btn btn-primary btn-icon h-[42px] w-[42px] shrink-0"
                    disabled={sending || !input.trim()}
                    aria-label="Send message"
                    title="Send message"
                  >
                    {sending ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Send size={16} aria-hidden="true" />}
                  </button>
                </form>
                <p className="px-4 pb-2.5 text-[10px] leading-snug" style={{ color: 'var(--muted)' }}>
                  AI assistant — it can make mistakes. It cannot operate controls, change records or see live numbers unless shown in the reply. Send feedback to your society admin.
                </p>
              </>
            )}
          </motion.section>
        ) : null}
      </AnimatePresence>
    </>
  );
}
