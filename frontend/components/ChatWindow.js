'use client';

import { useState, useRef, useEffect } from 'react';
import { motion } from 'framer-motion';
import { askQuestion } from '../lib/projects';

const SUGGESTED_QUESTIONS = [
  'Why was authentication changed?',
  'What are the biggest risks in recent commits?',
  'Explain the architecture.',
];

function CitationPill({ citation }) {
  if (citation.commit?.htmlUrl) {
    return (
      <a
        href={citation.commit.htmlUrl}
        target="_blank"
        rel="noreferrer"
        className="rounded-full bg-accent/10 px-2 py-0.5 text-[10px] text-accent hover:bg-accent/20"
      >
        {citation.label} ↗
      </a>
    );
  }
  return (
    <span className="rounded-full bg-accent/10 px-2 py-0.5 text-[10px] text-accent">
      {citation.label}
    </span>
  );
}

export default function ChatWindow({ projectId }) {
  const [messages, setMessages] = useState([]);
  const [chatId, setChatId] = useState(null);
  const [input, setInput] = useState('');
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState('');
  const bottomRef = useRef(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  async function send(question) {
    if (!question.trim() || asking) return;
    setError('');
    setAsking(true);
    setInput('');

    // optimistic user message
    setMessages((prev) => [...prev, { role: 'user', content: question, citations: [] }]);

    try {
      const chat = await askQuestion(projectId, question, chatId);
      setChatId(chat._id);
      setMessages(chat.messages);
    } catch (err) {
      setError(err.response?.data?.error?.message || 'Something went wrong.');
    } finally {
      setAsking(false);
    }
  }

  return (
    <div className="flex h-[600px] flex-col rounded-2xl border border-bg-border bg-bg-surface">
      <div className="flex-1 overflow-y-auto p-5">
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
            <p className="text-sm text-text-secondary">
              Ask anything about this project. Answers are grounded in analyzed commits.
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              {SUGGESTED_QUESTIONS.map((q) => (
                <button
                  key={q}
                  onClick={() => send(q)}
                  className="rounded-full border border-bg-border px-3 py-1.5 text-xs text-text-secondary hover:text-text-primary"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {messages.map((m, i) => (
              <motion.div
                key={i}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm ${
                    m.role === 'user'
                      ? 'bg-accent text-white'
                      : 'bg-bg-elevated text-text-primary'
                  }`}
                >
                  <p className="whitespace-pre-wrap">{m.content}</p>
                  {m.citations?.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {m.citations.map((c, ci) => (
                        <CitationPill key={ci} citation={c} />
                      ))}
                    </div>
                  )}
                </div>
              </motion.div>
            ))}
            {asking && (
              <div className="flex justify-start">
                <div className="rounded-2xl bg-bg-elevated px-4 py-2.5">
                  <div className="flex gap-1">
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-text-muted [animation-delay:-0.3s]" />
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-text-muted [animation-delay:-0.15s]" />
                    <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-text-muted" />
                  </div>
                </div>
              </div>
            )}
            <div ref={bottomRef} />
          </div>
        )}
      </div>

      {error && <p className="px-5 pb-1 text-xs text-red-400">{error}</p>}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
        className="flex gap-2 border-t border-bg-border p-3"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask about this codebase…"
          className="input-field flex-1"
        />
        <button
          type="submit"
          disabled={asking || !input.trim()}
          className="btn-secondary w-auto px-5"
        >
          Ask
        </button>
      </form>
    </div>
  );
}
