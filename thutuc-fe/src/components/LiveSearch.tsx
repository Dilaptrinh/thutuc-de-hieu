import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import type { SearchItem } from '../lib/types';

interface Props {
  apiBaseUrl: string;
  initialQuery?: string;
  autoFocus?: boolean;
  placeholder?: string;
}

const EXAMPLES = ['đổi bằng lái', 'khai sinh', 'lý lịch tư pháp'];

export default function LiveSearch({
  apiBaseUrl,
  initialQuery = '',
  autoFocus = false,
  placeholder = 'Nhập tên thủ tục (vd: đổi bằng lái)…',
}: Props) {
  const generatedId = useId();
  const inputId = `search-${generatedId}`;
  const listboxId = `${inputId}-listbox`;
  const [query, setQuery] = useState(initialQuery);
  const [items, setItems] = useState<SearchItem[]>([]);
  const [status, setStatus] = useState<'idle' | 'loading' | 'done' | 'error'>('idle');
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [searchedQuery, setSearchedQuery] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const q = query.trim();
    if (q === '') {
      setItems([]);
      setStatus('idle');
      setOpen(false);
      setActiveIndex(-1);
      setSearchedQuery('');
      return;
    }
    const controller = new AbortController();
    setStatus('loading');
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(`${apiBaseUrl}/api/v1/search?q=${encodeURIComponent(q)}`, {
          signal: controller.signal,
          headers: { Accept: 'application/json' },
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = (await response.json()) as { items: SearchItem[] };
        setItems(Array.isArray(data.items) ? data.items : []);
        setSearchedQuery(q);
        setStatus('done');
        setOpen(true);
        setActiveIndex(-1);
      } catch (error) {
        if ((error as Error).name === 'AbortError') return;
        setItems([]);
        setStatus('error');
        setOpen(true);
        setActiveIndex(-1);
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, apiBaseUrl, reloadKey]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent): void => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [open]);

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!open) setOpen(true);
      if (items.length > 0) setActiveIndex((index) => Math.min(items.length - 1, index + 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((index) => Math.max(0, index - 1));
    } else if (event.key === 'Escape') {
      setOpen(false);
      setActiveIndex(-1);
    } else if (event.key === 'Enter') {
      if (open && activeIndex >= 0 && items[activeIndex]) {
        event.preventDefault();
        window.location.href = `/thu-tuc/${items[activeIndex]!.slug}`;
      }
    }
  };

  const liveMessage =
    status === 'loading'
      ? 'Đang tìm kiếm'
      : status === 'done'
        ? `${items.length} kết quả cho ${searchedQuery}`
        : status === 'error'
          ? 'Lỗi tìm kiếm'
          : '';

  return (
    <div ref={rootRef} className="relative">
      <form action="/tim-kiem" method="get" role="search" className="search-form">
        <label htmlFor={inputId} className="sr-only">
          Tìm thủ tục hành chính
        </label>
        <input
          ref={inputRef}
          id={inputId}
          name="q"
          type="search"
          className="field search-input"
          value={query}
          placeholder={placeholder}
          autoComplete="off"
          autoFocus={autoFocus}
          spellCheck={false}
          role="combobox"
          aria-expanded={open}
          aria-controls={listboxId}
          aria-autocomplete="list"
          aria-activedescendant={activeIndex >= 0 && items[activeIndex] ? `${inputId}-opt-${activeIndex}` : undefined}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
          }}
          onFocus={() => {
            if (query.trim() !== '' && (items.length > 0 || status === 'done' || status === 'error')) setOpen(true);
          }}
          onKeyDown={onKeyDown}
        />
        {query !== '' && (
          <button
            type="button"
            className="search-clear"
            aria-label="Xóa từ khóa"
            onClick={() => {
              setQuery('');
              inputRef.current?.focus();
            }}
          >
            ×
          </button>
        )}
        <button type="submit" className="btn search-submit">
          Tìm thủ tục
        </button>
      </form>

      <p aria-live="polite" className="sr-only">
        {liveMessage}
      </p>

      {open && query.trim() !== '' && (
        <div className="search-panel">
          {status === 'loading' && items.length === 0 && <p className="search-empty">Đang tìm…</p>}
          {status === 'error' && (
            <p className="search-empty" role="alert">
              Không tìm được dữ liệu. Kiểm tra kết nối và{' '}
              <button type="button" className="btn-link" onClick={() => setReloadKey((key) => key + 1)}>
                thử lại
              </button>
              .
            </p>
          )}
          {status === 'done' && items.length === 0 && (
            <p className="search-empty">
              Không tìm thấy thủ tục phù hợp với “{searchedQuery}”. Thử từ khóa ngắn hơn hoặc gõ không dấu.
            </p>
          )}
          {items.length > 0 && (
            <ul id={listboxId} role="listbox" aria-label="Kết quả tìm kiếm">
              {items.map((item, index) => (
                <li key={item.slug} role="presentation">
                  <a
                    id={`${inputId}-opt-${index}`}
                    role="option"
                    aria-selected={index === activeIndex}
                    className="search-option"
                    href={`/thu-tuc/${item.slug}`}
                    onMouseEnter={() => setActiveIndex(index)}
                  >
                    <span className="block font-semibold text-ink">{item.title}</span>
                    <span className="mt-0.5 block text-[0.88rem] text-ink-soft line-clamp-2">{item.summary}</span>
                    <span className="mt-1 block text-[0.8rem] text-muted">{item.category_name}</span>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.88rem] text-muted">
        <span>Ví dụ:</span>
        {EXAMPLES.map((example) => (
          <button
            key={example}
            type="button"
            className="rounded-[3px] border-[1.5px] border-line-strong bg-surface px-2.5 py-1.5 text-[0.84rem] font-medium text-ink-soft hover:border-accent hover:bg-accent-soft hover:text-accent-strong"
            onClick={() => {
              setQuery(example);
              inputRef.current?.focus();
            }}
          >
            {example}
          </button>
        ))}
      </div>
    </div>
  );
}
