import type { Gif } from '@harmony/shared';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { StarIcon } from '../../components/Icons.js';
import { useApp } from '../../store/store.js';
import { useStillGifs } from './hooks.js';
import {
  KlipyError,
  findGifs,
  gifCategories,
  type GifCategory,
  type GifProblem,
  type ReadyAccess,
} from './klipy.js';
import { StarButton } from './StarButton.js';
import { useGifs } from './store.js';
import { intoColumns } from './columns.js';

const SEARCH_DELAY_MS = 450;
const TABS = { trending: 'Trending', categories: 'Categories', favorites: 'Favorites' } as const;
type Tab = keyof typeof TABS;

function GifGrid({ gifs, onPick }: { gifs: readonly Gif[]; onPick: (gif: Gif) => void }) {
  const still = useStillGifs();
  return (
    <div className="gif-grid">
      {intoColumns(gifs).map((column, index) => (
        <ul key={index}>
          {column.map((gif) => {
            const src = still ? (gif.thumbStill ?? gif.still) : (gif.thumb ?? gif.thumbStill);
            return (
              <li key={gif.slug} className="gif-tile">
                <button
                  type="button"
                  className="gif-choice"
                  aria-label={`Send GIF: ${gif.title || 'untitled'}`}
                  style={{ aspectRatio: `${String(gif.width)} / ${String(gif.height)}` }}
                  onClick={() => onPick(gif)}
                >
                  {src ? (
                    <img
                      src={src}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    gif.title || 'GIF'
                  )}
                </button>
                <StarButton gif={gif} />
              </li>
            );
          })}
        </ul>
      ))}
    </div>
  );
}

function Note({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="gif-note" role="status">
      <strong>{title}</strong>
      {children}
    </div>
  );
}

function ProblemNote({ problem, onRetry }: { problem: GifProblem; onRetry: () => void }) {
  const isAdmin = useApp((state) => state.me?.isAdmin ?? false);
  const retry = (
    <button type="button" className="button" onClick={onRetry}>
      Try again
    </button>
  );
  switch (problem) {
    case 'bad_key':
      return (
        <Note title="GIFs need a new key">
          <p>
            {isAdmin
              ? 'KLIPY, the GIF service, does not accept the key any more.'
              : 'Ask the person who runs this Harmony to check the GIF key.'}
          </p>
          {isAdmin && (
            <Link className="button" to="/settings/user/m/gifs">
              Open GIF settings
            </Link>
          )}
        </Note>
      );
    case 'limit':
      return (
        <Note title="Time for a short break">
          <p>
            Everyone here together has used up the GIF searches for now. Wait a while and try again.
            Your favorites still work.
          </p>
          {retry}
        </Note>
      );
    case 'offline':
      return (
        <Note title="Cannot reach the GIF service">
          <p>Check your internet connection. An ad blocker can also cause this.</p>
          {retry}
        </Note>
      );
    case 'trouble':
      return (
        <Note title="The GIF service is having trouble">
          <p>Wait a few minutes and try again.</p>
          {retry}
        </Note>
      );
  }
}

const problemOf = (error: unknown): GifProblem =>
  error instanceof KlipyError ? error.problem : 'trouble';

function Loading() {
  return (
    <div className="gif-grid" role="status" aria-label="Loading GIFs">
      {[0, 1].map((column) => (
        <ul key={column}>
          {[0, 1, 2].map((tile) => (
            <li key={tile} className="gif-skeleton" data-tall={(column + tile) % 2 || undefined} />
          ))}
        </ul>
      ))}
    </div>
  );
}

interface ResultsProps {
  access: ReadyAccess;
  /** Empty for what is trending. */
  query: string;
  onPick: (gif: Gif) => void;
}

/** Mounted anew for each query (by key), so a search starts clean. */
function Results({ access, query, onPick }: ResultsProps) {
  const [gifs, setGifs] = useState<readonly Gif[] | null>(null);
  const [page, setPage] = useState(1);
  const [next, setNext] = useState<number | null>(null);
  const [problem, setProblem] = useState<GifProblem | null>(null);
  const [tries, setTries] = useState(0);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    findGifs(access, query, page, controller.signal).then(
      (result) => {
        if (controller.signal.aborted) return;
        setGifs((current) => {
          const known = new Set(current?.map((gif) => gif.slug));
          return [...(current ?? []), ...result.gifs.filter((gif) => !known.has(gif.slug))];
        });
        setNext(result.hasNext ? page + 1 : null);
      },
      (error: unknown) => {
        if (!controller.signal.aborted) setProblem(problemOf(error));
      },
    );
    return () => controller.abort();
  }, [access, query, page, tries]);

  useEffect(() => {
    const el = end.current;
    if (!el || next === null) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setPage(next);
      },
      { root: el.closest('.gif-scroll'), rootMargin: '200px 0px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [next]);

  const note = problem && (
    <ProblemNote
      problem={problem}
      onRetry={() => {
        setProblem(null);
        setTries((n) => n + 1);
      }}
    />
  );
  if (gifs === null) return note ?? <Loading />;
  if (gifs.length === 0) {
    return (
      <Note title={query ? `No GIFs found for “${query}”` : 'Nothing to show right now'}>
        <p>Try another word, or a shorter one.</p>
      </Note>
    );
  }
  return (
    <>
      <GifGrid gifs={gifs} onPick={onPick} />
      {note}
      <div ref={end} />
    </>
  );
}

function Categories({
  access,
  onChoose,
}: {
  access: ReadyAccess;
  onChoose: (query: string) => void;
}) {
  const still = useStillGifs();
  const [categories, setCategories] = useState<readonly GifCategory[] | null>(null);
  const [problem, setProblem] = useState<GifProblem | null>(null);
  const [tries, setTries] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    gifCategories(access, controller.signal).then(setCategories, (error: unknown) => {
      if (!controller.signal.aborted) setProblem(problemOf(error));
    });
    return () => controller.abort();
  }, [access, tries]);

  if (problem) {
    return (
      <ProblemNote
        problem={problem}
        onRetry={() => {
          setProblem(null);
          setTries((n) => n + 1);
        }}
      />
    );
  }
  if (!categories) return <Loading />;
  if (categories.length === 0) return <Note title="No categories right now" />;
  return (
    <ul className="gif-categories">
      {categories.map((category) => (
        <li key={category.query}>
          <button type="button" onClick={() => onChoose(category.query)}>
            {category.preview && !still && (
              <img
                src={category.preview}
                alt=""
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
              />
            )}
            <span>{category.label}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function Favorites({ onPick }: { onPick: (gif: Gif) => void }) {
  const favorites = useGifs((state) => state.favorites);
  if (!favorites) return <Loading />;
  if (favorites.length === 0) {
    return (
      <Note title="No favorites yet">
        <p>
          Press the star <StarIcon width={16} height={16} /> on any GIF, here or in a chat, and it
          is kept in this list.
        </p>
      </Note>
    );
  }
  return <GifGrid gifs={favorites} onPick={onPick} />;
}

interface PickerProps {
  access: ReadyAccess;
  onPick: (gif: Gif) => void;
}

export function GifPicker({ access, onPick }: PickerProps) {
  const [tab, setTab] = useState<Tab>('trending');
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  const loadFavorites = useGifs((state) => state.loadFavorites);
  useEffect(() => void loadFavorites(), [loadFavorites]);

  // Searching on every letter would use up a test key's 100 requests an hour.
  useEffect(() => {
    const timer = setTimeout(() => setQuery(text.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [text]);

  const searchNow = (value: string) => {
    setText(value);
    setQuery(value.trim());
  };
  const searching = text.trim() !== '';

  let body: ReactNode;
  if (searching && !query) body = <Loading />;
  else if (searching) body = <Results access={access} query={query} onPick={onPick} />;
  else if (tab === 'categories') body = <Categories access={access} onChoose={searchNow} />;
  else if (tab === 'favorites') body = <Favorites onPick={onPick} />;
  else body = <Results access={access} query="" onPick={onPick} />;

  return (
    <div className="gif-picker">
      <input
        type="search"
        className="emoji-search"
        // KLIPY requires this wording.
        placeholder="Search KLIPY"
        aria-label="Search KLIPY"
        enterKeyHint="search"
        maxLength={100}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) searchNow(text);
        }}
      />
      <div className="gif-tabs" role="group" aria-label="GIFs to show">
        {(Object.keys(TABS) as Tab[]).map((id) => (
          <button
            key={id}
            type="button"
            aria-pressed={!searching && tab === id}
            onClick={() => {
              setTab(id);
              searchNow('');
            }}
          >
            {TABS[id]}
          </button>
        ))}
      </div>
      <div key={searching ? `search ${query}` : tab} className="gif-scroll">
        {body}
      </div>
      <p className="gif-credit">Powered by KLIPY</p>
    </div>
  );
}
