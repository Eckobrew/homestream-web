'use client';

import { sanitizeEpubDocument } from '@/lib/epub-security';

import React, { useEffect, useRef, useState, useCallback } from 'react';
import { apiFetch } from '@/api/client';
import type { BookItem, BookProgress } from '@/types';
import {
  X,
  Loader2,
  AlertCircle,
  Download,
} from 'lucide-react';

interface BookReaderProps {
  book: BookItem;
  initialProgress?: BookProgress | null;
  profileId?: string;
  onClose: () => void;
}

export function BookReader({
  book,
  initialProgress,
  profileId,
  onClose,
}: BookReaderProps) {
  const format = book.formats.includes('epub')
    ? 'epub'
    : book.formats.includes('pdf')
    ? 'pdf'
    : book.formats[0] || 'epub';

  const isSupportedFormat = format === 'epub' || format === 'pdf';
  const [loading, setLoading] = useState(isSupportedFormat);
  const [error, setError] = useState(
    isSupportedFormat ? '' : `Format "${format.toUpperCase()}" cannot be read in the browser. Use Download instead.`
  );
  const [percent, setPercent] = useState<number>(initialProgress?.percent || 0);
  const percentRef = useRef(percent);
  useEffect(() => { percentRef.current = percent; }, [percent]);
  const [locationLabel, setLocationLabel] = useState<string>('');
  const [turnAnim, setTurnAnim] = useState<'next' | 'prev' | null>(null);
  const turnTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const turnStepTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [wide, setWide] = useState(false);
  const [pdfArea, setPdfArea] = useState({ width: 0, height: 0 });
  const pdfAreaRef = useRef<HTMLDivElement>(null);
  const pagesPerTurn = wide ? 2 : 1;
  const [hoverTop, setHoverTop] = useState(false);

  // EPUB refs
  const epubContainerRef = useRef<HTMLDivElement | null>(null);
  const renditionRef = useRef<any>(null);
  const bookInstanceRef = useRef<any>(null);

  // PDF state & refs
  const pdfDocRef = useRef<any>(null);
  const [pdfPage, setPdfPage] = useState<number>(() => {
    const p = Number(initialProgress?.location);
    return Number.isFinite(p) && p >= 1 ? Math.floor(p) : 1;
  });
  const [pdfTotal, setPdfTotal] = useState<number>(0);
  const leftCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const rightCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Interactive drag curl state (pointer / touch tracking)
  const bookSpreadRef = useRef<HTMLDivElement | null>(null);
  const pointerDownRef = useRef<{ x: number; y: number } | null>(null);
  const [dragCurl, setDragCurl] = useState<{ dir: 'next' | 'prev'; progress: number } | null>(null);

  useEffect(() => {
    const media = window.matchMedia('(min-width: 768px)');
    const update = () => setWide(media.matches);
    update();
    media.addEventListener('change', update);
    return () => {
      media.removeEventListener('change', update);
      if (turnTimerRef.current) clearTimeout(turnTimerRef.current);
      if (turnStepTimerRef.current) clearTimeout(turnStepTimerRef.current);
    };
  }, []);

  const fileUrl = useCallback(
    (dl = false) => {
      const params = new URLSearchParams({
        bookId: book.id,
        format,
        ...(dl ? { download: '1' } : {}),
        ...(profileId ? { userId: profileId } : {}),
      });
      return `/api/v1/books/file?${params.toString()}`;
    },
    [book.id, format, profileId]
  );

  const persistProgress = useCallback(
    (loc: string, pct: number, spineIndex?: number, spinePct?: number) => {
      const params = profileId ? `?userId=${encodeURIComponent(profileId)}` : '';
      void apiFetch(`/api/books/progress${params}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bookId: book.id,
          location: loc,
          percent: Math.round(pct * 10) / 10,
          format,
          ...(typeof spineIndex === 'number' ? { spineIndex } : {}),
          ...(typeof spinePct === 'number' ? { spinePct: Math.round(spinePct * 10) / 10 } : {}),
        }),
      }).catch(() => undefined);
    },
    [book.id, format, profileId]
  );

  const turnPage = useCallback(async (forward: boolean) => {
    if (turnAnim || loading || error) return;

    const nextPdfPage = forward ? pdfPage + pagesPerTurn : Math.max(1, pdfPage - pagesPerTurn);
    if (format === 'pdf' && (nextPdfPage === pdfPage || nextPdfPage > pdfTotal)) return;

    const rendition = renditionRef.current;
    if (format === 'epub') {
      const location = rendition?.location;
      if (!location || (forward ? location.atEnd : location.atStart)) return;
    }

    setTurnAnim(forward ? 'next' : 'prev');
    if (turnTimerRef.current) clearTimeout(turnTimerRef.current);
    if (turnStepTimerRef.current) clearTimeout(turnStepTimerRef.current);

    turnStepTimerRef.current = setTimeout(() => {
      void (async () => {
        try {
          if (format === 'pdf') setPdfPage(nextPdfPage);
          else if (format === 'epub') await (forward ? rendition.next() : rendition.prev());
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Unable to turn the page');
        }
      })();
    }, 180);

    turnTimerRef.current = setTimeout(() => {
      setTurnAnim(null);
    }, 520);
  }, [format, pdfPage, pdfTotal, pagesPerTurn, loading, error, turnAnim]);

  const goPrev = useCallback(() => { void turnPage(false); }, [turnPage]);
  const goNext = useCallback(() => { void turnPage(true); }, [turnPage]);

  // EPUB 2-page spread loader
  useEffect(() => {
    if (format !== 'epub') return;
    let cancelled = false;
    const controller = new AbortController();
    setLoading(true);
    setError('');

    (async () => {
      try {
        const res = await apiFetch(fileUrl(false), { signal: controller.signal });
        if (!res.ok) throw new Error(`Could not load book (${res.status})`);
        const buf = await res.arrayBuffer();
        if (cancelled || !epubContainerRef.current) return;

        const mod: any = await import('epubjs');
        const ePub = mod.default || mod;
        const epubBook = ePub(buf);
        bookInstanceRef.current = epubBook;

        epubContainerRef.current.innerHTML = '';
        const rendition = epubBook.renderTo(epubContainerRef.current, {
          width: '100%',
          height: '100%',
          spread: 'auto',
          minSpreadWidth: 690,
          flow: 'paginated',
        });
        renditionRef.current = rendition;

        // Sanitize inert chapters before serialization into browser frames.
        epubBook.spine.hooks.content.register(sanitizeEpubDocument);

        rendition.themes.default({
          html: { background: '#f7f1e3 !important' },
          body: {
            background: '#f7f1e3 !important',
            color: '#231c14 !important',
            'font-family': '"Palatino Linotype", "Book Antiqua", Palatino, Georgia, serif !important',
            'line-height': '1.78 !important',
            'font-size': 'clamp(0.95rem, 2.4vw, 1.0625rem) !important',
            'text-align': 'justify !important',
            'overflow-wrap': 'anywhere',
          },
          'p': {
            'text-indent': '1.4em !important',
            'margin-top': '0 !important',
            'margin-bottom': '0.45em !important',
          },
          'h1, h2, h3, h4': {
            color: '#1b140e !important',
            'font-family': 'Georgia, serif !important',
            'text-align': 'center !important',
            'letter-spacing': '0.04em !important',
          },
          'img, svg, video': {
            'max-width': '100% !important',
            'max-height': 'calc(100vh - 72px) !important',
            'object-fit': 'contain',
          },
          'a, a:link, a:visited': { color: '#7c2d12 !important', 'text-decoration': 'none !important' },
        });

        await epubBook.ready;
        const spineIdx = typeof (initialProgress as any)?.spineIndex === 'number'
          ? (initialProgress as any).spineIndex
          : (() => {
              const m = /^ch:(\d+):/.exec(initialProgress?.location || '');
              return m ? Number(m[1]) : undefined;
            })();
        const restoreSpinePct = typeof (initialProgress as any)?.spinePct === 'number'
          ? (initialProgress as any).spinePct
          : undefined;
        const hasCfi = Boolean(initialProgress?.location && initialProgress.location.startsWith('epubcfi('));
        const startLoc = hasCfi
          ? initialProgress!.location
          : (spineIdx !== undefined ? epubBook.spine?.get?.(spineIdx)?.href : undefined);
        let restoringIntraChapter = Boolean(!hasCfi && spineIdx !== undefined && restoreSpinePct && restoreSpinePct > 0);
        rendition.on('relocated', (loc: any) => {
          const cfi = loc?.start?.cfi || '';
          const idx = typeof loc?.start?.index === 'number' ? loc.start.index : undefined;
          const displayed = loc?.start?.displayed;
          if (displayed?.page && displayed?.total) {
            setLocationLabel(`${displayed.page} / ${displayed.total}`);
          }
          const localPct = displayed?.total > 1
            ? Math.round(((Math.max(1, displayed.page || 1) - 1) / (displayed.total - 1)) * 1000) / 10
            : 0;
          let pct = percentRef.current;
          if (epubBook.locations?.length?.() > 0 && cfi) {
            pct = Math.max(0, Math.min(100, (epubBook.locations.percentageFromCfi(cfi) || 0) * 100));
            setPercent(pct);
          }
          if (cfi && !restoringIntraChapter) persistProgress(cfi, pct, idx, localPct);
        });

        await rendition.display(startLoc);
        if (restoringIntraChapter && !cancelled) {
          const curDisplayed = rendition.currentLocation?.()?.start?.displayed;
          const totalInChapter = Number(curDisplayed?.total || 0);
          const steps = totalInChapter > 1
            ? Math.round(((restoreSpinePct || 0) / 100) * (totalInChapter - 1))
            : 0;
          for (let s = 0; s < steps && !cancelled; s++) {
            await rendition.next();
          }
          restoringIntraChapter = false;
          const finalLoc = rendition.currentLocation?.()?.start;
          if (finalLoc?.cfi && !cancelled) {
            const fp = finalLoc.displayed?.total > 1
              ? Math.round(((Math.max(1, finalLoc.displayed.page || 1) - 1) / (finalLoc.displayed.total - 1)) * 1000) / 10
              : 0;
            persistProgress(finalLoc.cfi, percentRef.current, finalLoc.index, fp);
          }
        }

        void epubBook.ready
          .then(() => epubBook.locations.generate(1200))
          .then(() => {
            const cfi = rendition.currentLocation?.()?.start?.cfi;
            if (cfi && !cancelled) {
              const pct = Math.max(0, Math.min(100, (epubBook.locations.percentageFromCfi(cfi) || 0) * 100));
              setPercent(pct);
            }
          })
          .catch(() => undefined);

        if (!cancelled) setLoading(false);
      } catch (err: any) {
        if (!cancelled) {
          setError(err?.message || 'Unable to open EPUB');
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
      try {
        renditionRef.current?.destroy?.();
        bookInstanceRef.current?.destroy?.();
      } catch {
        // ignore cleanup errors
      }
    };
  }, [format, fileUrl]);

  // PDF 2-page spread loader
  useEffect(() => {
    if (format !== 'pdf') return;
    let cancelled = false;
    const controller = new AbortController();
    setLoading(true);
    setError('');

    (async () => {
      try {
        const res = await apiFetch(fileUrl(false), { signal: controller.signal });
        if (!res.ok) throw new Error(`Could not load PDF (${res.status})`);
        const buf = await res.arrayBuffer();
        if (cancelled) return;

        const pdfModuleUrl = new URL('pdfjs-dist/build/pdf.mjs', import.meta.url).toString();
        const pdfjs: typeof import('pdfjs-dist') = await import(/* webpackIgnore: true */ pdfModuleUrl);
        pdfjs.GlobalWorkerOptions.workerSrc = new URL(
          'pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url
        ).toString();
        const doc = await pdfjs.getDocument({ data: new Uint8Array(buf) }).promise;
        if (cancelled) {
          try { await (doc as any).destroy?.(); } catch {}
          return;
        }
        pdfDocRef.current = doc;
        const totalPages = Math.max(1, doc.numPages || 1);
        setPdfTotal(totalPages);
        setPdfPage((prev) => Math.min(totalPages, Math.max(1, prev)));
        setLoading(false);
      } catch (err: any) {
        if (!cancelled) {
          setError(err?.message || 'Unable to render PDF');
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
      try {
        pdfDocRef.current?.destroy?.();
      } catch {
        // ignore
      }
      pdfDocRef.current = null;
    };
  }, [format, fileUrl]);

  useEffect(() => {
    const area = pdfAreaRef.current;
    if (!area || loading || error) return;
    const observer = new ResizeObserver(([entry]) => {
      setPdfArea({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(area);
    return () => observer.disconnect();
  }, [format, loading, error]);

  // Fit the PDF page or spread inside the available paper area.
  useEffect(() => {
    if (format !== 'pdf' || !pdfDocRef.current || loading || pdfArea.width <= 24 || pdfArea.height <= 0) return;
    let cancelled = false;
    const activeTasks: Array<{ cancel?: () => void }> = [];
    const doc = pdfDocRef.current;

    const renderPage = async (pageNum: number, canvas: HTMLCanvasElement | null) => {
      if (!canvas) return;
      if (pageNum < 1 || pageNum > doc.numPages) {
        canvas.width = 0;
        canvas.height = 0;
        return;
      }
      const page = await doc.getPage(pageNum);
      if (cancelled) return;
      const baseViewport = page.getViewport({ scale: 1 });
      const maxHeight = pdfArea.height;
      const maxWidth = (pdfArea.width - (wide ? 24 : 0)) / pagesPerTurn;
      const scale = Math.min(maxWidth / baseViewport.width, maxHeight / baseViewport.height);
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const viewport = page.getViewport({ scale: scale * dpr });
      const buffer = document.createElement('canvas');
      buffer.width = viewport.width;
      buffer.height = viewport.height;
      const context = buffer.getContext('2d');
      if (!context) return;
      const task = page.render({ canvas: buffer, canvasContext: context, viewport });
      activeTasks.push(task);
      await task.promise;
      if (cancelled) return;
      canvas.width = buffer.width;
      canvas.height = buffer.height;
      canvas.style.width = `${Math.round(viewport.width / dpr)}px`;
      canvas.style.height = `${Math.round(viewport.height / dpr)}px`;
      canvas.getContext('2d')?.drawImage(buffer, 0, 0);
    };

    void (async () => {
      await Promise.all([
        renderPage(pdfPage, leftCanvasRef.current),
        wide ? renderPage(pdfPage + 1, rightCanvasRef.current) : Promise.resolve(),
      ]);
      if (cancelled) return;
      const pct = pdfTotal > 0 ? Math.min(100, Math.round((Math.min(pdfTotal, pdfPage + pagesPerTurn - 1) / pdfTotal) * 100)) : 0;
      setPercent(pct);
      setLocationLabel(
        wide && pdfPage + 1 <= pdfTotal
          ? `${pdfPage}–${pdfPage + 1} / ${pdfTotal}`
          : `${pdfPage} / ${pdfTotal}`
      );
      persistProgress(String(pdfPage), pct);
    })().catch((err: unknown) => {
      if (!cancelled) setError(err instanceof Error ? err.message : 'Unable to render PDF');
    });

    return () => {
      cancelled = true;
      for (const task of activeTasks) {
        try { task.cancel?.(); } catch {}
      }
    };
  }, [format, pdfPage, pdfTotal, loading, persistProgress, pagesPerTurn, wide, pdfArea]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft') goPrev();
      else if (e.key === 'ArrowRight' || e.key === ' ') {
        if (e.key === ' ') e.preventDefault();
        goNext();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [goPrev, goNext, onClose]);

  return (
    <div
      className="fixed inset-0 z-50 bg-[radial-gradient(ellipse_at_center,#231a14_0%,#0c0907_100%)] flex items-center justify-center select-none overflow-hidden p-2 sm:p-6 md:p-10"
      onMouseMove={(e) => {
        setHoverTop(e.clientY < 68);
        if (pointerDownRef.current && bookSpreadRef.current) {
          const dx = e.clientX - pointerDownRef.current.x;
          const dy = e.clientY - pointerDownRef.current.y;
          if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) {
            const rect = bookSpreadRef.current.getBoundingClientRect();
            const dir = dx < 0 ? 'next' : 'prev';
            const progress =
              dir === 'next'
                ? Math.max(0.02, Math.min(0.98, (rect.right - e.clientX) / Math.max(1, rect.width)))
                : Math.max(0.02, Math.min(0.98, (e.clientX - rect.left) / Math.max(1, rect.width)));
            setDragCurl({ dir, progress });
          }
        }
      }}
      onMouseDown={(e) => {
        pointerDownRef.current = { x: e.clientX, y: e.clientY };
      }}
      onMouseUp={(e) => {
        const start = pointerDownRef.current;
        pointerDownRef.current = null;
        if (dragCurl) {
          const shouldTurn = dragCurl.progress > 0.18 || (start ? Math.abs(e.clientX - start.x) > 48 : false);
          const dir = dragCurl.dir;
          setDragCurl(null);
          if (shouldTurn) {
            if (dir === 'next') goNext();
            else goPrev();
          }
        }
      }}
      onTouchStart={(e) => {
        const touch = e.touches[0];
        pointerDownRef.current = e.touches.length === 1 ? { x: touch.clientX, y: touch.clientY } : null;
      }}
      onTouchMove={(e) => {
        const touch = e.touches[0];
        if (!touch || !pointerDownRef.current || !bookSpreadRef.current) return;
        const dx = touch.clientX - pointerDownRef.current.x;
        const dy = touch.clientY - pointerDownRef.current.y;
        if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) {
          const rect = bookSpreadRef.current.getBoundingClientRect();
          const dir = dx < 0 ? 'next' : 'prev';
          const progress =
            dir === 'next'
              ? Math.max(0.02, Math.min(0.98, (rect.right - touch.clientX) / Math.max(1, rect.width)))
              : Math.max(0.02, Math.min(0.98, (touch.clientX - rect.left) / Math.max(1, rect.width)));
          setDragCurl({ dir, progress });
        }
      }}
      onTouchCancel={() => {
        pointerDownRef.current = null;
        setDragCurl(null);
      }}
      onTouchEnd={(e) => {
        const start = pointerDownRef.current;
        pointerDownRef.current = null;
        const end = e.changedTouches[0];
        if (dragCurl) {
          const dx = start && end ? end.clientX - start.x : 0;
          const shouldTurn = dragCurl.progress > 0.18 || Math.abs(dx) > 48;
          const dir = dragCurl.dir;
          setDragCurl(null);
          if (shouldTurn) {
            e.preventDefault();
            if (dir === 'next') goNext();
            else goPrev();
          }
          return;
        }
        if (!start || !end) return;
        const dx = end.clientX - start.x;
        const dy = end.clientY - start.y;
        if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy)) {
          e.preventDefault();
          if (dx < 0) goNext();
          else goPrev();
        }
      }}
    >
      {/* Subtle auto-hiding close bookmark in top-right */}
      <button
        onClick={onClose}
        aria-label="Close book"
        title="Close book (Esc)"
        className={`fixed top-0 right-8 z-40 px-3 pt-4 pb-5 rounded-b-md bg-gradient-to-b from-red-800 to-red-950 text-amber-100/90 shadow-xl border-x border-b border-red-700/50 transition-all duration-300 ${
          hoverTop ? 'translate-y-0 opacity-100' : '-translate-y-2 opacity-40 hover:opacity-100 hover:translate-y-0'
        }`}
      >
        <X size={16} />
      </button>

      {/* Outer Hardcover Leather Binding */}
      <div
        className="relative w-full max-w-6xl h-full max-h-[880px] rounded-[18px] p-2.5 sm:p-4 bg-gradient-to-b from-[#3b2316] via-[#27160e] to-[#1b0f09] shadow-[0_35px_90px_rgba(0,0,0,0.95),inset_0_1px_1px_rgba(255,255,255,0.12)] border border-[#4e3020]/70 flex items-center justify-center"
      >
        {/* Stacked Paper Edges Effect */}
        <div className="relative w-full h-full rounded-[11px] bg-[#dfd3be] p-[5px] sm:p-[7px] shadow-[inset_0_0_0_1px_#b8a286,inset_0_0_0_3px_#e9ddc7,inset_0_0_0_4px_#c7b598]">
          {/* Open Book Cream Spread */}
          <div ref={bookSpreadRef} className="relative w-full h-full rounded-[8px] isolate border border-[#d4c3a8] bg-[#f7f1e3] shadow-[inset_0_0_55px_rgba(120,90,55,0.22)] overflow-hidden flex flex-col justify-between">
            {/* Interactive Finger-Tracked Page Curl Overlay */}
            {dragCurl && (
              <div className="pointer-events-none absolute inset-0 z-30 overflow-hidden">
                <div
                  style={{
                    transform:
                      dragCurl.dir === 'next'
                        ? `translateX(${65 - dragCurl.progress * 140}%) skewX(${-8 - dragCurl.progress * 8}deg)`
                        : `translateX(${-65 + dragCurl.progress * 140}%) skewX(${8 + dragCurl.progress * 8}deg)`,
                  }}
                  className={
                    dragCurl.dir === 'next'
                      ? 'hs-ibooks-curl-drag-next absolute inset-y-0 right-0 w-full'
                      : 'hs-ibooks-curl-drag-prev absolute inset-y-0 left-0 w-full'
                  }
                />
              </div>
            )}

            {/* Classic iBooks-style Page Curl Overlay */}
            {turnAnim && (
              <div className="pointer-events-none absolute inset-0 z-30 overflow-hidden">
                <div
                  className={
                    turnAnim === 'next'
                      ? 'hs-ibooks-curl-next absolute inset-y-0 right-0 w-full'
                      : 'hs-ibooks-curl-prev absolute inset-y-0 left-0 w-full'
                  }
                />
              </div>
            )}

            {/* Running Book Header inside Paper Margins */}
            <div className="pointer-events-none z-20 flex items-center justify-between gap-3 shrink-0 px-5 sm:px-12 pt-2.5 text-[11px] tracking-[0.18em] uppercase font-serif text-[#7b6a55]/80">
              <span className="min-w-0 flex-1 break-words line-clamp-2 italic">{book.author}</span>
              <span className="min-w-0 flex-1 break-words line-clamp-2 text-right">{book.title}</span>
            </div>

            {/* Center Book Spine Crease & Shadow */}
            {!loading && !error && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 left-0 w-5 md:left-1/2 md:-translate-x-1/2 md:w-14 z-20 bg-gradient-to-r from-[#493019]/30 to-transparent md:from-transparent md:via-[#493019]/40 md:to-transparent"
              />
            )}

            {/* Invisible Left & Right Page Click Zones for Natural Page Turning */}
            {!loading && !error && (
              <>
                <div
                  onClick={goPrev}
                  title="Previous page"
                  className="absolute inset-y-0 left-0 w-[12%] touch-none z-20 cursor-w-resize"
                />
                <div
                  onClick={goNext}
                  title="Next page"
                  className="absolute inset-y-0 right-0 w-[12%] touch-none z-20 cursor-e-resize"
                />
              </>
            )}

            {/* Main Book Content Area */}
            <div className="relative flex-1 min-h-0 w-full overflow-hidden flex items-center justify-center px-4 sm:px-7">
              {loading && (
                <div className="flex flex-col items-center gap-3 text-[#6e5c46] font-serif">
                  <Loader2 size={30} className="animate-spin text-[#8c3b2b]" />
                  <span className="text-xs italic tracking-wider">Opening volume…</span>
                </div>
              )}

              {error && (
                <div className="max-w-md rounded-xl border border-[#b98b68] bg-[#efe5d2] p-6 text-center space-y-3 text-[#3a2a1d] font-serif z-30">
                  <AlertCircle size={26} className="text-[#8c2d19] mx-auto" />
                  <p className="text-sm">{error}</p>
                  <a
                    href={fileUrl(true)}
                    className="inline-flex items-center gap-2 rounded-lg bg-[#7c2d12] px-4 py-2 text-xs font-semibold text-amber-50"
                  >
                    <Download size={14} /> Download file
                  </a>
                </div>
              )}

              {format === 'epub' && (
                <div
                  ref={epubContainerRef}
                  className="w-full h-full overflow-hidden bg-[#f7f1e3]"
                />
              )}

              {format === 'pdf' && !loading && !error && (
                <div ref={pdfAreaRef} className="grid grid-cols-1 md:grid-cols-2 gap-6 items-center justify-items-center w-full h-full overflow-hidden py-2 bg-[#f7f1e3]">
                  <canvas ref={leftCanvasRef} className="rounded-sm mix-blend-multiply max-w-full" />
                  <canvas ref={rightCanvasRef} className="rounded-sm mix-blend-multiply max-w-full hidden md:block" />
                </div>
              )}
            </div>

            {/* Classic Printed Folio Footer inside Paper Margins */}
            <div className="pointer-events-none z-20 flex items-center justify-between gap-2 shrink-0 px-5 sm:px-12 pb-2.5 text-[11px] font-serif text-[#7b6a55]/85">
              <span>{locationLabel}</span>
              <span className="italic">{Math.round(percent)}%</span>
            </div>
          </div>
        </div>
      </div>

      <style jsx>{`
        .hs-ibooks-curl-drag-next {
          background: linear-gradient(
            100deg,
            transparent 0%,
            rgba(35, 22, 12, 0.32) 36%,
            #efe5d0 42%,
            #fdf9f0 48%,
            #e5d6bc 55%,
            rgba(25, 16, 8, 0.28) 61%,
            transparent 70%
          );
        }
        .hs-ibooks-curl-drag-prev {
          background: linear-gradient(
            -100deg,
            transparent 0%,
            rgba(35, 22, 12, 0.32) 36%,
            #efe5d0 42%,
            #fdf9f0 48%,
            #e5d6bc 55%,
            rgba(25, 16, 8, 0.28) 61%,
            transparent 70%
          );
        }
        .hs-ibooks-curl-next {
          background: linear-gradient(
            100deg,
            transparent 0%,
            rgba(35, 22, 12, 0.28) 36%,
            #efe5d0 42%,
            #fdf9f0 48%,
            #e5d6bc 55%,
            rgba(25, 16, 8, 0.24) 61%,
            transparent 70%
          );
          animation: ibooksCurlNext 520ms cubic-bezier(0.22, 0.61, 0.36, 1) forwards;
        }
        .hs-ibooks-curl-prev {
          background: linear-gradient(
            -100deg,
            transparent 0%,
            rgba(35, 22, 12, 0.28) 36%,
            #efe5d0 42%,
            #fdf9f0 48%,
            #e5d6bc 55%,
            rgba(25, 16, 8, 0.24) 61%,
            transparent 70%
          );
          animation: ibooksCurlPrev 520ms cubic-bezier(0.22, 0.61, 0.36, 1) forwards;
        }
        @keyframes ibooksCurlNext {
          0% {
            transform: translateX(65%) skewX(-8deg);
            opacity: 0;
          }
          18% {
            opacity: 1;
          }
          82% {
            opacity: 1;
          }
          100% {
            transform: translateX(-75%) skewX(-16deg);
            opacity: 0;
          }
        }
        @keyframes ibooksCurlPrev {
          0% {
            transform: translateX(-65%) skewX(8deg);
            opacity: 0;
          }
          18% {
            opacity: 1;
          }
          82% {
            opacity: 1;
          }
          100% {
            transform: translateX(75%) skewX(16deg);
            opacity: 0;
          }
        }
      `}</style>
    </div>
  );
}
