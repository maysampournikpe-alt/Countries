import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { LevelIcon } from '../components/LevelIcon';
import { Button, Chip, LinkButton, PageHeader, Panel } from '../components/ui';
import { COUNTRIES } from '../data/countries';
import { LEVEL_INFO, levelOf, MASTERY_STREAK, type Level } from '../engine/mastery';
import { dueCodes, prioritizedReviews } from '../engine/planner';
import { shuffle } from '../engine/time';
import { QuizRunner, type QuizResult } from '../quiz/QuizRunner';
import { Summary } from '../quiz/Summary';
import { useStore } from '../store/store';

const TRAINABLE: Level[] = ['learning', 'reviewing', 'provisional'];

/** Rounds of shuffled flags: each flag appears as many times as it still needs to reach a 3-in-a-row recall streak. */
export function masteryRounds(codes: string[], progress: Record<string, { recallStreak?: number }>): string[] {
  const need = (c: string) => Math.max(1, MASTERY_STREAK - (progress[c]?.recallStreak ?? 0));
  const out: string[] = [];
  for (let r = 0; r < MASTERY_STREAK; r++) {
    const round = shuffle(codes.filter((c) => need(c) > r));
    if (out.length && round[0] === out[out.length - 1] && round.length > 1) round.push(round.shift()!); // never the same flag twice in a row
    out.push(...round);
  }
  return out;
}

export default function Review() {
  const progress = useStore((s) => s.progress);
  const settings = useStore((s) => s.settings);
  const completeSession = useStore((s) => s.completeSession);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [params] = useSearchParams();
  const fromLink = (params.get('train') ?? '').split(',').filter((l): l is Level => TRAINABLE.includes(l as Level));
  const [levels, setLevels] = useState<Level[]>(fromLink.length ? fromLink : TRAINABLE);
  const [training, setTraining] = useState(false);
  const [result, setResult] = useState<QuizResult | null>(null);
  const [seed, setSeed] = useState(0);
  const now = useMemo(() => Date.now(), [seed]); // fixed per visit so the list doesn't shift mid-read
  const due = useMemo(() => {
    const d = new Set(dueCodes(progress, now));
    return prioritizedReviews(progress, now).filter((c) => d.has(c));
  }, [progress, now]);
  const cap = settings.dailyMinutes === 0 ? 200 : settings.dailyMinutes * 5;
  const nextDue = useMemo(() => {
    const times = COUNTRIES.map((c) => progress[c.code]?.card?.due.getTime()).filter((t): t is number => !!t && t > now);
    return times.length ? Math.min(...times) : null;
  }, [progress, now]);
  // Every learned flag, weakest first, so you can review everything today without waiting for due dates.
  const allLearned = useMemo(() => {
    const ranked = prioritizedReviews(progress, now + 365 * 86400000);
    const rest = shuffle(COUNTRIES.map((c) => c.code).filter((c) => (progress[c]?.card || progress[c]?.introduced) && !ranked.includes(c)));
    return [...ranked.filter((c) => progress[c]?.card || progress[c]?.introduced), ...rest];
  }, [progress, now]);
  const byLevel = useMemo(() => {
    const m = { learning: [], reviewing: [], provisional: [] } as Record<string, string[]>;
    for (const c of allLearned) m[levelOf(progress[c])]?.push(c);
    return m;
  }, [allLearned, progress]);
  const toTrain = allLearned.filter((c) => levels.includes(levelOf(progress[c])));
  const shaky = useMemo(() => prioritizedReviews(progress, now + 2 * 86400000).filter((c) => !due.includes(c)).slice(0, 15), [progress, now, due]);

  if (result)
    return (
      <Summary
        title={training ? 'Training complete' : 'Daily Review complete'}
        answers={result.answers}
        onAgain={() => { setResult(null); setCodes(null); setTraining(false); setSeed((s) => s + 1); }}
        extra={training && <LinkButton to="/exam" className="mt-5">Take the Final Mastery Exam</LinkButton>}
      />
    );
  if (codes)
    return (
      <QuizRunner
        questions={codes.map((code) => ({ code, format: 'recall' }))}
        mode="review"
        requeueWrong
        onFinish={(r) => {
          completeSession({});
          setResult(r);
        }}
      />
    );

  return (
    <div className="max-w-3xl">
      <PageHeader title="Daily Review" subtitle="Flags that spaced repetition says are due — reviewed just before you would forget them." />
      {allLearned.length > 0 && (
        <Panel className="p-6 mb-4">
          <h2 className="text-xl font-semibold">Train the flags you haven't mastered yet</h2>
          <p className="mt-1 text-ink-soft">Pick which groups to train. Each flag comes back, in later rounds, until you have recalled it 3 times in a row. That masters it. Stop whenever you like; progress is saved. Then take the Final Exam.</p>
          <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Mastery levels to train">
            {TRAINABLE.map((l) => (
              <Chip key={l} active={levels.includes(l)} onClick={() => setLevels(levels.includes(l) ? levels.filter((x) => x !== l) : [...levels, l])}>
                <span className="inline-flex items-center gap-1.5"><LevelIcon level={l} /> {LEVEL_INFO[l].label} <b className="tabular-nums">{byLevel[l].length}</b></span>
              </Chip>
            ))}
          </div>
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <Button size="lg" disabled={!toTrain.length} onClick={() => { setTraining(true); setCodes(masteryRounds(toTrain, progress)); }}>Train {toTrain.length} flags now</Button>
            {!toTrain.length && <span className="text-sm text-ink-soft">{levels.length ? 'No flags in the selected groups.' : 'Select at least one group.'}</span>}
            <LinkButton to="/exam" variant="ghost">Go to the Final Exam</LinkButton>
          </div>
        </Panel>
      )}
      <Panel className="p-6">
        {due.length ? (
          <>
            <p className="font-display text-5xl font-semibold tabular-nums">{due.length}</p>
            <p className="text-ink-soft">flags due now{due.length > cap && `. Today's session covers the ${cap} most important; the rest are spread over the next days so nothing piles up.`}</p>
            <div className="mt-5 flex flex-wrap gap-3">
              <Button size="lg" onClick={() => setCodes(due.slice(0, cap))}>Review {Math.min(cap, due.length)} flags</Button>
              {due.length > cap && <Button size="lg" variant="secondary" onClick={() => setCodes(due)}>Review all {due.length} due now</Button>}
            </div>
          </>
        ) : (
          <>
            <h2 className="text-xl font-semibold">Nothing is due right now</h2>
            <p className="mt-1 text-ink-soft">
              {nextDue ? `Your next review is due ${new Date(nextDue).toLocaleString(undefined, { weekday: 'long', hour: 'numeric', minute: '2-digit' })}.` : 'Learn some flags first and reviews will be scheduled automatically.'} You can still review everything right now below.
            </p>
            <div className="mt-5 flex flex-wrap gap-3">
              <LinkButton to="/learn">Smart Training</LinkButton>
              {shaky.length > 0 && <Button variant="secondary" onClick={() => setCodes(shaky)}>Practise {shaky.length} shaky flags early</Button>}
            </div>
          </>
        )}
      </Panel>
      {allLearned.length > 0 && (
        <Panel className="p-6 mt-4">
          <h2 className="text-xl font-semibold">Review all learned flags now</h2>
          <p className="mt-1 text-ink-soft">All {allLearned.length} flags you have learned, weakest first, no waiting for due dates. Stop any time; every answer is saved. A flag is mastered after 3 correct answers in a row, at your own pace.</p>
          <Button size="lg" className="mt-5" onClick={() => setCodes(allLearned)}>Review all {allLearned.length} now</Button>
        </Panel>
      )}
    </div>
  );
}
