import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useApp } from '../state/AppContext.jsx';
import { Icon, PageTitle, PaywallModal, Spinner } from '../components/ui.jsx';

const SUGGESTIONS = [
  'Replace Friday dinner with something quick',
  'Make this week cheaper',
  'Suggest high-protein alternatives for my snacks',
  'What can I make with eggs, rice and spinach?',
  'Give me a 15-minute breakfast idea',
];

export default function Assistant() {
  const { subscription, pushToast } = useApp();
  const [messages, setMessages] = useState([]);
  const [aiEnabled, setAiEnabled] = useState(true);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [planUpdate, setPlanUpdate] = useState(null);
  const [paywall, setPaywall] = useState(false);
  const endRef = useRef(null);

  const load = useCallback(async () => {
    try {
      const data = await api('/assistant/messages');
      setMessages(data.messages || []);
      setAiEnabled(Boolean(data.ai));
    } catch (err) {
      pushToast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [pushToast]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [messages, sending]);

  const send = async (text) => {
    const message = (text ?? input).trim();
    if (!message || sending) return;
    setSending(true);
    setPlanUpdate(null);
    setInput('');
    setMessages((list) => [...list, { id: `local-${Date.now()}`, role: 'user', content: message, meta: {} }]);
    try {
      const data = await api('/assistant', { method: 'POST', body: { message } });
      setMessages(data.messages || []);
      if (data.changedPlan) setPlanUpdate({ changed: true });
    } catch (err) {
      if (err.status === 402) { setPaywall(true); setMessages((list) => list.slice(0, -1)); setInput(message); }
      else {
        pushToast(err.message, 'error');
        setMessages((list) => [...list, { id: `err-${Date.now()}`, role: 'assistant', content: 'Something went wrong sending that. Please try again.', meta: { engine: 'builtin' } }]);
      }
    } finally {
      setSending(false);
    }
  };

  const clearChat = async () => {
    try {
      await api('/assistant/messages', { method: 'DELETE' });
      setMessages([]);
      setPlanUpdate(null);
      pushToast('Conversation cleared', 'info');
    } catch (err) { pushToast(err.message, 'error'); }
  };

  return (
    <div className="page assistant-page fade-up">
      <PageTitle
        eyebrow="AI food assistant"
        title="Ask anything about your food"
        text="Questions, swaps and ideas — the assistant can also edit your meal plan for you."
        actions={
          <div className="row gap-10 wrap">
            <span className={`chip ${aiEnabled ? 'ai' : ''}`}><Icon name="sparkle" size={13} /> {aiEnabled ? 'MealMate AI' : 'Built-in assistant'}</span>
            {messages.length ? <button type="button" className="btn btn-ghost btn-sm" onClick={clearChat}><Icon name="trash" size={15} /> Clear</button> : null}
          </div>
        }
      />

      {!aiEnabled ? (
        <p className="notice"><Icon name="info" size={15} /> The built-in assistant is running right now (meals, swaps and budget answers still work). Add an OPENAI_API_KEY in Settings → Environment variables to enable full conversational AI.</p>
      ) : null}

      <section className="chat card">
        <div className="chat-body" aria-live="polite">
          {loading ? <div className="page-loader"><Spinner /></div> : null}
          {!loading && messages.length === 0 ? (
            <div className="chat-empty">
              <span className="empty-icon"><Icon name="chat" size={26} /></span>
              <h3>How can I help with your week?</h3>
              <p className="muted">Ask a question, or tell me to change something — I can replace a meal, cut costs or find something high-protein.</p>
              <div className="chat-suggest">
                {SUGGESTIONS.map((s) => <button type="button" key={s} className="suggest-chip" onClick={() => send(s)} disabled={sending}>{s}</button>)}
              </div>
            </div>
          ) : null}

          {messages.map((m) => (
            <div key={m.id} className={`bubble-row ${m.role === 'user' ? 'user' : 'assistant'}`}>
              {m.role === 'assistant' ? <span className="bot-avatar"><Icon name="sparkle" size={15} /></span> : null}
              <div className={`bubble ${m.role}`}>
                <p>{m.content}</p>
                {m.meta?.changedPlan ? <span className="bubble-flag"><Icon name="check" size={12} /> Meal plan updated</span> : null}
              </div>
            </div>
          ))}

          {sending ? (
            <div className="bubble-row assistant">
              <span className="bot-avatar"><Icon name="sparkle" size={15} /></span>
              <div className="bubble assistant typing"><span /><span /><span /></div>
            </div>
          ) : null}
          <div ref={endRef} />
        </div>

        {planUpdate ? (
          <div className="chat-plan-update">
            <span><Icon name="check" size={15} /> Your meal plan has been updated.</span>
            <Link to="/app/planner" className="btn btn-outline btn-sm">Open planner <Icon name="arrowRight" size={14} /></Link>
          </div>
        ) : null}

        <form className="chat-input" onSubmit={(e) => { e.preventDefault(); send(); }}>
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={subscription?.premium ? 'Ask for a swap, cheaper week, recipe idea…' : 'Ask a question (5 messages a day on Free)'}
            aria-label="Message the food assistant"
            maxLength={800}
          />
          <button type="submit" className="btn btn-primary send-btn" disabled={sending || !input.trim()} aria-label="Send message">
            {sending ? <Spinner small /> : <Icon name="send" size={18} />}
          </button>
        </form>
      </section>

      {paywall ? (
        <PaywallModal
          title="You’ve used your free messages for today"
          message="Free members get 5 assistant messages a day. Upgrade to Premium for unlimited AI assistance and unlimited meal-plan changes."
          onClose={() => setPaywall(false)}
        />
      ) : null}
    </div>
  );
}
