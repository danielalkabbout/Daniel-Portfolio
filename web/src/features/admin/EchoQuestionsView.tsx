import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../api/client';
import { useUi } from './ui';
import { Head } from './views';

interface EchoItem {
  at: string;
  question: string;
  answer: string;
  answeredBy: 'rules' | 'ai' | 'suggestion';
  country: string;
  device: string;
  conversation: string;
}

interface EchoList {
  total: number;
  conversations: number;
  answeredBy: Partial<Record<EchoItem['answeredBy'], number>>;
  top: { question: string; n: number }[];
  items: EchoItem[];
}

const RANGES = [7, 30, 90] as const;

const BY: Record<EchoItem['answeredBy'], { label: string; hint: string }> = {
  rules: { label: 'Built-in answer', hint: 'Answered instantly from your CV' },
  ai: { label: 'AI answer', hint: 'Answered by Gemini from your published content' },
  suggestion: { label: 'Suggestion tapped', hint: 'They tapped one of the suggested questions' },
};

const flag = (cc: string) =>
  cc.length === 2 ? String.fromCodePoint(...[...cc.toUpperCase()].map((c) => 0x1f1a5 + c.charCodeAt(0))) : '';

let regionNames: Intl.DisplayNames | null = null;
const countryName = (cc: string) => {
  try {
    regionNames ??= new Intl.DisplayNames(['en'], { type: 'region' });
    return regionNames.of(cc.toUpperCase()) ?? cc;
  } catch {
    return cc;
  }
};

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/**
 * What visitors ask Echo, newest first. Only you see this: it shows what people want to know about you,
 * and which questions the built-in answers miss (those go to the AI), so you know what to add to the site.
 */
export function EchoQuestionsView() {
  const { ask, toast } = useUi();
  const qc = useQueryClient();
  const [days, setDays] = useState<(typeof RANGES)[number]>(30);
  const [filter, setFilter] = useState<'' | EchoItem['answeredBy']>('');
  const [open, setOpen] = useState<number | null>(null);
  const [more, setMore] = useState(false);
  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ['admin', 'echo-questions', days],
    queryFn: () => api<EchoList>(`/api/admin/echo/questions?days=${days}&take=500`),
    refetchInterval: 60_000,
    staleTime: 30_000,
  });

  const items = (data?.items ?? []).filter((x) => !filter || x.answeredBy === filter);
  const list = more ? items : items.slice(0, 40);

  const clear = async () => {
    if (
      !(await ask({
        title: 'Delete every saved question?',
        text: 'The list starts again from empty. This cannot be undone.',
        ok: 'Delete questions',
        danger: true,
      }))
    )
      return;
    try {
      const r = await api<{ deleted: number }>('/api/admin/echo/questions', { method: 'DELETE' });
      await qc.invalidateQueries({ queryKey: ['admin', 'echo-questions'] });
      toast(`Deleted ${r.deleted} questions`);
    } catch (e) {
      toast((e as Error).message, 'err');
    }
  };

  return (
    <>
      <Head
        title="Echo questions"
        desc="What visitors ask Echo, newest first. Only you can see this. It shows what people want to know about you, and which questions needed the AI, so you know what to add to your site."
        actions={
          <>
            <button type="button" className="adm-btn ghost" onClick={() => void clear()}>
              Clear
            </button>
            <button type="button" className="adm-btn ghost" disabled={isFetching} onClick={() => void refetch()}>
              {isFetching ? 'Refreshing…' : 'Refresh'}
            </button>
          </>
        }
      />

      <div className="adm-seg" role="tablist" aria-label="Time range">
        {RANGES.map((r) => (
          <button key={r} type="button" role="tab" aria-selected={days === r} onClick={() => setDays(r)}>
            Last {r} days
          </button>
        ))}
      </div>

      {isLoading ? (
        <p className="adm-muted">Loading questions…</p>
      ) : error ? (
        <p className="adm-warn">Could not load questions: {(error as Error).message}</p>
      ) : !data || data.total === 0 ? (
        <section className="adm-card adm-echo-empty">
          <h3>No questions yet</h3>
          <p className="adm-muted">
            When someone asks Echo something on your home page, it appears here with Echo's answer. Your own devices
            aren't counted.
          </p>
        </section>
      ) : (
        <>
          <div className="adm-stats adm-vstats adm-echo-stats">
            <div>
              <b>{data.total}</b>
              <span>Questions</span>
              <small>in {data.conversations} conversations</small>
            </div>
            <div>
              <b>{data.answeredBy.rules ?? 0}</b>
              <span>Built-in answers</span>
              <small>answered from your CV</small>
            </div>
            <div>
              <b>{data.answeredBy.ai ?? 0}</b>
              <span>AI answers</span>
              <small>the built-in answers didn't cover them</small>
            </div>
            <div>
              <b>{data.answeredBy.suggestion ?? 0}</b>
              <span>Suggestions tapped</span>
              <small>suggested questions</small>
            </div>
          </div>

          {data.top.length > 0 && (
            <section className="adm-card adm-echo-top">
              <h3>Asked more than once</h3>
              <ol>
                {data.top.map((t) => (
                  <li key={t.question}>
                    <span>{t.question}</span>
                    <b>{t.n}×</b>
                  </li>
                ))}
              </ol>
            </section>
          )}

          <section className="adm-card adm-echo-list">
            <div className="adm-chips" role="group" aria-label="Filter by answer">
              <button type="button" aria-pressed={!filter} onClick={() => setFilter('')}>
                All <b>{data.total}</b>
              </button>
              {(Object.keys(BY) as EchoItem['answeredBy'][]).map((k) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={filter === k}
                  onClick={() => setFilter(filter === k ? '' : k)}
                >
                  {BY[k].label} <b>{data.answeredBy[k] ?? 0}</b>
                </button>
              ))}
            </div>
            <ul>
              {list.map((x, i) => (
                <li key={`${x.at}-${i}`} className={open === i ? 'open' : undefined}>
                  <button type="button" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)}>
                    <span className="adm-echo-q">{x.question}</span>
                    <small>
                      <span className={`adm-echo-by ${x.answeredBy}`} title={BY[x.answeredBy].hint}>
                        {BY[x.answeredBy].label}
                      </span>
                      {[when(x.at), x.device, x.country && `${flag(x.country)} ${countryName(x.country)}`]
                        .filter(Boolean)
                        .map((s) => ` · ${s}`)}
                    </small>
                  </button>
                  {open === i && x.answer && (
                    <p className="adm-echo-a">
                      <b>Echo answered:</b> {x.answer}
                    </p>
                  )}
                </li>
              ))}
            </ul>
            {items.length > list.length && (
              <button type="button" className="adm-btn ghost" onClick={() => setMore(true)}>
                Show all {items.length}
              </button>
            )}
          </section>
        </>
      )}
    </>
  );
}
