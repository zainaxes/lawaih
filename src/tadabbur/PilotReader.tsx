import React, { useEffect, useRef, useState } from 'react';
import { Guide } from './Guide';
import './studio.css';

type Word = { text: string; start?: number; end?: number };
type Verse = {
  anchor: string;
  words: Word[];
  translation?: Partial<Record<'Urdu' | 'English', string>>;
  tafseer?: string;
  background?: string;
};
type Page = { surah: string; number: number; verses: Verse[] };
type Entry = { source: string; citation: string; text: string; grade?: string };
export type Edition = {
  pages: Page[];
  recording?: string;
  hadith: Entry[];
  masail: Entry[];
};
const empty: Edition = { pages: [], hadith: [], masail: [] };
const noPack = async () => null;
const spaces = ['Quran', 'Hadith', 'Masail', 'Guide'] as const;
type Space = (typeof spaces)[number];
function stored(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function save(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {}
}

export default function PilotReader({
  ayah,
  onNavigate,
  loadPack = noPack,
  edition = empty
}: {
  ayah: number;
  onNavigate: (p: string) => void;
  loadPack?: () => Promise<Map<string, string> | null>;
  edition?: Edition;
}) {
  const [pages, setPages] = useState(edition.pages),
    [error, setError] = useState(false),
    [retry, setRetry] = useState(0);
  const [space, setSpace] = useState<Space>('Quran'),
    [index, setIndex] = useState(0),
    [query, search] = useState('');
  const [light, theme] = useState(() => stored('tadabbur-theme') === 'light'),
    [demo, setDemo] = useState(() => !stored('tadabbur-tour'));
  const [translated, translate] = useState(false),
    [language, lang] = useState<'Urdu' | 'English'>('Urdu');
  const [selection, select] = useState<{
    anchor: string;
    text: string;
    x: number;
    y: number;
    first: Word;
  } | null>(null);
  const [modal, show] = useState<{ title: string; text: string } | null>(null),
    [chat, open] = useState(false),
    [context, attach] = useState('');
  const [playing, play] = useState(false),
    [time, clock] = useState(-1);
  const audio = useRef<HTMLAudioElement>(null),
    dialog = useRef<HTMLDialogElement>(null),
    touch = useRef(0);
  const page = pages[index],
    verse = page?.verses.find((v) => v.anchor === selection?.anchor);
  useEffect(() => {
    let alive = true;
    setError(false);
    loadPack()
      .then((pack) => {
        if (!alive) return;
        const result = edition.pages.length
          ? edition.pages
          : pack
          ? [
              {
                surah: 'Al-Fatihah',
                number: 1,
                verses: Array.from(pack, ([anchor, text]) => ({
                  anchor,
                  words: [{ text }]
                }))
              }
            ]
          : [];
        setPages(result);
        setIndex(
          Math.max(
            0,
            result.findIndex((p) =>
              p.verses.some((v) => v.anchor === '1:' + ayah)
            )
          )
        );
      })
      .catch(() => {
        if (alive) {
          setPages([]);
          setError(true);
        }
      });
    return () => {
      alive = false;
    };
  }, [ayah, edition, loadPack, retry]);
  function turn(i: number) {
    select(null);
    setIndex(Math.max(0, Math.min(i, pages.length - 1)));
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        space !== 'Quran' ||
        modal ||
        chat ||
        playing ||
        demo ||
        /INPUT|TEXTAREA|SELECT|BUTTON/.test((e.target as HTMLElement).tagName)
      )
        return;
      if (['ArrowLeft', 'ArrowRight'].includes(e.key)) {
        e.preventDefault();
        turn(index + (e.key === 'ArrowRight' ? 1 : -1));
      }
    }
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [space, index, pages, playing, modal, chat, demo]);
  useEffect(() => {
    if (modal || demo) dialog.current?.showModal();
    else dialog.current?.close();
  }, [modal, demo]);
  function dismiss() {
    if (demo) {
      save('tadabbur-tour', 'done');
      setDemo(false);
    }
    show(null);
  }
  function recite(word?: Word) {
    if (!audio.current || word?.start === undefined) return;
    audio.current.currentTime = word.start;
    audio.current
      .play()
      .catch(() => show({ title: 'Recite', text: 'Recording unavailable.' }));
  }
  function pick(v: Verse, w: Word, el: HTMLElement, whole = false) {
    if (playing) {
      recite(w);
      return;
    }
    const range = window.getSelection();
    const rect = el.getBoundingClientRect();
    const text = whole
      ? v.words.map((x) => x.text).join(' ')
      : range?.toString().trim() || w.text;
    select({ anchor: v.anchor, text, x: rect.left, y: rect.bottom, first: w });
  }
  const entries =
    space === 'Hadith'
      ? edition.hadith.filter(
          (entry) =>
            ['Sahih al-Bukhari', 'Sahih Muslim'].includes(entry.source) &&
            entry.grade &&
            entry.citation
        )
      : edition.masail.filter(
          (entry) =>
            ['Bahar-e-Shariat', 'Dar-ul-Ifta'].includes(entry.source) &&
            entry.citation
        );
  return (
    <section
      className={'td-studio ' + (light ? 'td-light' : '')}
      aria-label="Tadabbur"
    >
      <header>
        <button
          onClick={() => onNavigate('/explore')}
          aria-label="Return to Explore"
        >
          ‹ Lawaih
        </button>
        <strong>Tadabbur</strong>
        <button
          onClick={() => {
            theme(!light);
            save('tadabbur-theme', light ? 'dark' : 'light');
          }}
        >
          {light ? 'Dark' : 'Light'}
        </button>
      </header>
      <nav aria-label="Tadabbur spaces">
        {spaces.map((s) => (
          <button
            key={s}
            aria-current={space === s ? 'page' : undefined}
            onClick={() => {
              audio.current?.pause();
              setSpace(s);
              select(null);
              search('');
              open(false);
            }}
          >
            {s}
          </button>
        ))}
      </nav>
      {space === 'Quran' ? (
        <>
          <div className="td-tools">
            <select
              aria-label="Surah and page"
              value={index}
              disabled={!page}
              onChange={(e) => turn(+e.target.value)}
            >
              {pages.length ? (
                pages.map((p, i) => (
                  <option key={p.number} value={i}>
                    {p.surah} · {p.number}
                  </option>
                ))
              ) : (
                <option>Al-Fatihah</option>
              )}
            </select>
            <button
              aria-pressed={translated}
              onClick={() => translate(!translated)}
            >
              Translation
            </button>
            <select
              aria-label="Translation language"
              value={language}
              onChange={(e) => lang(e.target.value as typeof language)}
            >
              <option>Urdu</option>
              <option>English</option>
            </select>
            <button
              disabled={
                !edition.recording ||
                page?.verses[0]?.words[0]?.start === undefined
              }
              onClick={() =>
                playing
                  ? audio.current?.pause()
                  : recite(page?.verses[0]?.words[0])
              }
            >
              {playing ? 'Pause' : 'Recite'}
            </button>
          </div>
          <article
            className="td-mushaf"
            onTouchStart={(e) => {
              touch.current = e.touches[0].clientX;
            }}
            onTouchEnd={(e) => {
              const dx = e.changedTouches[0].clientX - touch.current;
              if (
                !playing &&
                !window.getSelection()?.toString() &&
                Math.abs(dx) > 70
              )
                turn(index + (dx < 0 ? 1 : -1));
            }}
          >
            {page ? (
              page.verses.map((v) => (
                <React.Fragment key={v.anchor}>
                  <span
                    lang="ar"
                    dir="rtl"
                    onPointerUp={(e) => {
                      const range = window.getSelection();
                      if (
                        playing ||
                        !range?.rangeCount ||
                        range.isCollapsed ||
                        !e.currentTarget.contains(
                          range.getRangeAt(0).commonAncestorContainer
                        )
                      )
                        return;
                      const start = range
                        .getRangeAt(0)
                        .startContainer.parentElement?.closest<HTMLElement>(
                          '[data-word]'
                        );
                      if (start)
                        pick(v, v.words[Number(start.dataset.word)], start);
                    }}
                  >
                    {v.words.map((w, i) => (
                      <React.Fragment key={i}>
                        <span
                          data-word={i}
                          role="button"
                          tabIndex={0}
                          className={
                            playing &&
                            w.start !== undefined &&
                            w.end !== undefined &&
                            time >= w.start &&
                            time < w.end
                              ? 'td-spoken'
                              : ''
                          }
                          onClick={(e) => pick(v, w, e.currentTarget)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') pick(v, w, e.currentTarget);
                          }}
                        >
                          {w.text}
                        </span>{' '}
                      </React.Fragment>
                    ))}
                    <button
                      aria-label={'Select ayah ' + v.anchor}
                      onClick={(e) =>
                        pick(v, v.words[0], e.currentTarget, true)
                      }
                    >
                      {v.anchor}
                    </button>
                  </span>
                  {translated && (
                    <small dir="auto" lang={language === 'Urdu' ? 'ur' : 'en'}>
                      {v.translation?.[language] || 'Translation unavailable'}
                    </small>
                  )}{' '}
                </React.Fragment>
              ))
            ) : (
              <div className="td-empty" role="status">
                {error
                  ? 'The local pack could not be opened.'
                  : 'No approved passage is available for this ayah.'}
                {error && (
                  <button onClick={() => setRetry((x) => x + 1)}>Retry</button>
                )}
              </div>
            )}
          </article>
          <div className="td-pages">
            <button
              disabled={playing || index === 0}
              onClick={() => turn(index - 1)}
            >
              Prev
            </button>
            <span>{page?.number ?? '—'}</span>
            <button
              disabled={playing || index + 1 >= pages.length}
              onClick={() => turn(index + 1)}
            >
              Next
            </button>
          </div>
          {edition.recording && (
            <audio
              ref={audio}
              src={edition.recording}
              preload="none"
              onPlay={() => play(true)}
              onPause={() => play(false)}
              onEnded={() => play(false)}
              onTimeUpdate={(e) => {
                const t = e.currentTarget.currentTime;
                clock(t);
                const next = pages[index + 1]?.verses[0]?.words[0]?.start;
                if (next !== undefined && t >= next) turn(index + 1);
              }}
            />
          )}
        </>
      ) : space !== 'Guide' ? (
        <article className="td-library">
          <h1>{space}</h1>
          <label>
            <input
              aria-label={'Search ' + space}
              placeholder={'Search ' + space}
              value={query}
              onChange={(e) => search(e.target.value)}
            />
          </label>
          {entries
            .filter((x) =>
              (x.text + ' ' + x.source + ' ' + x.citation)
                .toLowerCase()
                .includes(query.toLowerCase())
            )
            .map((x) => (
              <section key={x.citation}>
                <h2>{x.source}</h2>
                <p dir="auto">{x.text}</p>
                <cite>
                  {x.citation} {x.grade}
                </cite>
              </section>
            ))}
          {!entries.some((x) =>
            (x.text + ' ' + x.source + ' ' + x.citation)
              .toLowerCase()
              .includes(query.toLowerCase())
          ) && <p>{query ? 'No results' : 'No verified entries available.'}</p>}
        </article>
      ) : null}
      {selection && (
        <div
          className="td-actions"
          style={{
            left: Math.min(selection.x, Math.max(8, window.innerWidth - 460)),
            top: Math.min(selection.y + 6, window.innerHeight - 100)
          }}
        >
          {[
            'Recite',
            'Translation',
            'Tafseer',
            'Shan-e-Nuzul',
            'Bookmark',
            'Ask Guide'
          ].map((a) => (
            <button
              key={a}
              disabled={
                a === 'Recite' &&
                (!edition.recording || selection.first.start === undefined)
              }
              onClick={() => {
                if (a === 'Ask Guide') {
                  attach(selection.anchor + ' · ' + selection.text);
                  open(true);
                } else if (a === 'Recite') recite(selection.first);
                else if (a === 'Bookmark') {
                  save(
                    'tadabbur-bookmark-' + selection.anchor,
                    selection.anchor
                  );
                  show({ title: 'Bookmark', text: selection.anchor });
                } else
                  show({
                    title: a,
                    text:
                      (a === 'Translation'
                        ? verse?.translation?.[language]
                        : a === 'Tafseer'
                        ? verse?.tafseer
                        : verse?.background) || 'Verified content unavailable.'
                  });
                select(null);
              }}
            >
              {a}
            </button>
          ))}
        </div>
      )}
      <Guide
        full={space === 'Guide'}
        open={chat}
        toggle={() => open(!chat)}
        context={context}
        clear={() => attach('')}
      />
      <dialog ref={dialog} onCancel={dismiss}>
        <h2>{demo ? 'Select a word to study it.' : modal?.title}</h2>
        <p dir="auto">
          {demo ? 'Choose Recite to listen in place.' : modal?.text}
        </p>
        <button onClick={dismiss}>{demo ? 'Skip' : 'Close'}</button>
      </dialog>
    </section>
  );
}
