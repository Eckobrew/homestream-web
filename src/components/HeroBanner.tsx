'use client';
import { observeVisible } from '@/lib/viewport';
import { trackRecommendation } from '@/lib/recommendation-client';
import { apiFetch } from '@/api/client';

import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Play, RotateCcw, Info, Volume2, VolumeX, Plus, Check, ChevronLeft, ChevronRight, Download } from 'lucide-react';
import { MediaItem } from '@/types';

interface HeroBannerProps {
  items: MediaItem[];
  onPlay: (item: MediaItem) => void;
  onOpenModal: (item: MediaItem) => void;
  onRequest?: (item: MediaItem) => void;
}

export const HeroBanner: React.FC<HeroBannerProps> = ({
  items,
  onPlay: playAction,
  onOpenModal: detailsAction,
  onRequest,
}) => {
  const onPlay = (item: MediaItem) => { trackRecommendation(item, 'attempt', 'hero'); playAction(item); };
  const onOpenModal = (item: MediaItem) => { trackRecommendation(item, 'detail', 'hero'); detailsAction(item); };
  const heroRef = useRef<HTMLDivElement>(null);
  const [heroVisible, setHeroVisible] = useState(true);
  // Start with the highest-ranked hero.
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isMuted, setIsMuted] = useState(true);
  const [inMyList, setInMyList] = useState(false);
  const [showVideo, setShowVideo] = useState(false);
  const [isHovering, setIsHovering] = useState(false);
  const [heroTrailerKey, setHeroTrailerKey] = useState<string | null>(null);
  const heroVideoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => { setCurrentIndex(0); }, [items[0]?.id]);
  useEffect(() => {
    if (!heroRef.current) return;
    return observeVisible(heroRef.current, setHeroVisible);
  }, []);
  const currentItem = items[currentIndex] || items[0];
  useEffect(() => {
    let active = true;
    const sync = () => {
      if (!currentItem?.id) { setInMyList(false); return; }
      apiFetch('/api/watchlist')
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (active && Array.isArray(data?.items)) {
            setInMyList(data.items.some((w: { itemId: string }) => w.itemId === currentItem.id));
          }
        })
        .catch(() => {});
    };
    sync();
    window.addEventListener('homestream-watchlist-updated', sync);
    return () => { active = false; window.removeEventListener('homestream-watchlist-updated', sync); };
  }, [currentItem?.id]);
  const hasResume = Boolean(
    (currentItem?.playbackPositionTicks && currentItem.playbackPositionTicks > 0) ||
    (currentItem?.progressPercent && currentItem.progressPercent > 0)
  );

  useEffect(() => {
    if (!currentItem || !heroVisible || document.visibilityState === 'hidden') return;
    const timer = setTimeout(() => trackRecommendation(currentItem, 'impression', 'hero'), 1000);
    return () => clearTimeout(timer);
  }, [currentItem?.id, heroVisible]);

  // Auto-cycle through items every 9 seconds
  useEffect(() => {
    if (!items || items.length <= 1 || isHovering || !heroVisible || window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) return;

    const interval = setInterval(() => {
      setCurrentIndex((prev) => (prev + 1) % items.length);
    }, 9000);

    return () => clearInterval(interval);
  }, [items, isHovering, heroVisible]);

  const libraryPreview = currentItem?.videoStreamUrl?.startsWith('/api/preview-stream?')
    ? currentItem.videoStreamUrl : undefined;

  // Start the current title’s trailer after the slide settles.
  useEffect(() => {
    setShowVideo(false);
    setHeroTrailerKey(null);
    if (!currentItem || !heroVisible || !window.matchMedia?.('(hover: hover) and (pointer: fine)')?.matches
      || window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) return;

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      if (document.hidden) return;
      if (libraryPreview) {
        setShowVideo(true);
        return;
      }
      if (currentItem.source === 'native') return;
      const tmdb = currentItem.tmdbId || (currentItem.id.startsWith('tmdb-') ? Number(currentItem.id.replace(/^tmdb-(?:movie-|tv-)?/, '')) : undefined);
      const type = currentItem.type === 'Series' ? 'tv' : 'movie';
      try {
        const res = await apiFetch(`/api/trailer?tmdbId=${tmdb || ''}&type=${type}&itemId=${currentItem.id}`, { signal: controller.signal });
        const data = res.ok ? await res.json() : null;
        if (!controller.signal.aborted && data?.trailer?.key) {
          setHeroTrailerKey(data.trailer.key);
          setShowVideo(true);
        }
      } catch { /* keep the artwork */ }
    }, 1800);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [currentItem, libraryPreview, heroVisible]);

  const nextHero = useCallback(() => {
    if (!items || items.length === 0) return;
    setCurrentIndex((prev) => (prev + 1) % items.length);
  }, [items]);

  const prevHero = useCallback(() => {
    if (!items || items.length === 0) return;
    setCurrentIndex((prev) => (prev - 1 + items.length) % items.length);
  }, [items]);

  const toggleMute = () => {
    const nextMute = !isMuted;
    setIsMuted(nextMute);
    if (heroVideoRef.current) {
      heroVideoRef.current.muted = nextMute;
    }
  };

  if (!currentItem) return null;

  return (
    <div
      ref={heroRef}
      className="relative w-full h-[70vh] md:h-[85vh] lg:h-[90vh] select-none overflow-hidden group/hero"
      onMouseEnter={() => setIsHovering(true)}
      onMouseLeave={() => setIsHovering(false)}
    >
      {/* Background image with crossfade */}
      <div
        key={`bg-${currentItem.id}`}
        className="absolute inset-0 bg-cover bg-center transition-all duration-1000 animate-fade-in"
        style={{
          backgroundImage: `url(${currentItem.backdropUrl || currentItem.posterUrl})`,
        }}
      />

      {showVideo && libraryPreview && (
        <video key={libraryPreview} src={libraryPreview} autoPlay muted loop playsInline
          onError={() => setShowVideo(false)}
          className="absolute inset-0 h-full w-full object-cover pointer-events-none" />
      )}

      {showVideo && heroTrailerKey && (
        <div className="absolute inset-0 w-full h-full overflow-hidden bg-black pointer-events-none">
          <video
            key={heroTrailerKey}
            ref={heroVideoRef}
            src={`/api/v1/youtube/stream-video?videoId=${encodeURIComponent(heroTrailerKey)}`}
            autoPlay
            muted={isMuted}
            loop
            playsInline
            onError={() => setShowVideo(false)}
            className="w-full h-full object-cover scale-110 pointer-events-none"
          />
        </div>
      )}

      {/* Cinematic Gradients: bottom fade, left side fade, top subtle shadow */}
      <div className="absolute inset-0 bg-gradient-to-t from-[#141414] via-[#141414]/40 to-black/60 pointer-events-none" />
      <div className="absolute inset-0 bg-gradient-to-r from-[#141414] via-[#141414]/75 to-transparent w-full md:w-3/4 pointer-events-none" />

      {/* Manual Hero Navigation Arrows (hover) */}
      {items.length > 1 && (
        <>
          <button
            onClick={prevHero}
            className="absolute left-2 top-1/2 -translate-y-1/2 z-30 p-2 rounded-full bg-black/40 hover:bg-black/70 text-white/70 hover:text-white opacity-0 group-hover/hero:opacity-100 transition-opacity backdrop-blur-sm"
            title="Previous Featured Title"
          >
            <ChevronLeft size={36} />
          </button>
          <button
            onClick={nextHero}
            className="absolute right-2 top-1/2 -translate-y-1/2 z-30 p-2 rounded-full bg-black/40 hover:bg-black/70 text-white/70 hover:text-white opacity-0 group-hover/hero:opacity-100 transition-opacity backdrop-blur-sm"
            title="Next Featured Title"
          >
            <ChevronRight size={36} />
          </button>
        </>
      )}

      {/* Content Container */}
      <div className="relative z-30 h-full flex flex-col justify-end px-4 md:px-12 pb-24 md:pb-32 max-w-3xl space-y-3 md:space-y-4 pointer-events-none">
        {/* Type / Series Badge */}
        <div className="flex items-center space-x-2 text-xs font-bold tracking-widest text-red-500 uppercase pointer-events-auto">
          <span className="bg-red-600 text-white px-1.5 py-0.5 rounded text-[10px] tracking-normal font-black">
            HF
          </span>
          <span>{currentItem.type === 'Series' ? 'SERIES' : 'FILM'}</span>
          {currentItem.source === 'native' && (
            <span className="text-emerald-400 font-semibold">
              • Ready to stream
            </span>
          )}
        </div>

        {/* Title */}
        <h1
          key={`title-${currentItem.id}`}
          className="text-3xl sm:text-5xl md:text-6xl font-black text-white drop-shadow-md tracking-tight leading-tight animate-fade-in pointer-events-auto"
        >
          {currentItem.title}
        </h1>

        {/* Metadata Row */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm font-semibold text-gray-200 pointer-events-auto">
          {typeof currentItem.matchPercentage === 'number' && currentItem.matchPercentage > 0 ? (
            <span className="text-emerald-400 font-bold">{currentItem.matchPercentage}% Match</span>
          ) : null}
          {currentItem.communityRating ? <span className="text-emerald-400">{currentItem.communityRating.toFixed(1)}/10</span> : null}
          {currentItem.year && <span>{currentItem.year}</span>}
          {currentItem.rating && <span className="border border-gray-400/60 px-1 py-0.2 text-xs rounded text-gray-300 font-normal">{currentItem.rating}</span>}
          {typeof currentItem.seasonsCount === 'number' && currentItem.seasonsCount > 0 && (
            <span>{currentItem.seasonsCount} Season{currentItem.seasonsCount > 1 ? 's' : ''}</span>
          )}
          {typeof currentItem.durationMinutes === 'number' && currentItem.durationMinutes > 0 && (
            <span>{Math.floor(currentItem.durationMinutes / 60)}h {currentItem.durationMinutes % 60}m</span>
          )}
          {/* Dynamic Resolution & HDR Badges */}
          {currentItem.resolution ? (
            <span className="border border-gray-400/40 text-[10px] px-1 py-0.5 rounded font-mono text-gray-300">
              {currentItem.resolution}
            </span>
          ) : currentItem.source === 'native' || currentItem.source === 'demo' ? (
            <span className="border border-gray-400/40 text-[10px] px-1 py-0.5 rounded font-mono text-gray-400">
              HD
            </span>
          ) : null}
          {currentItem.hasHdr && (
            <span className="border border-amber-500/70 text-[10px] px-1.5 py-0.5 rounded font-mono text-amber-400 font-bold bg-amber-950/30">
              HDR
            </span>
          )}
          {currentItem.audioQuality && (
            <span className="border border-gray-400/40 text-[10px] px-1 py-0.5 rounded font-mono text-gray-300">
              {currentItem.audioQuality}
            </span>
          )}
        </div>

        {/* AI Blurb & Hook */}
        {currentItem.aiReason && (
          <p
            key={`reason-${currentItem.id}`}
            className="text-xs md:text-sm font-medium text-emerald-300/95 drop-shadow max-w-xl animate-fade-in pointer-events-auto"
          >
            {currentItem.aiReason}
          </p>
        )}
        {currentItem.aiHook && (
          <p
            key={`hook-${currentItem.id}`}
            className="text-xs md:text-sm italic text-sky-200/90 drop-shadow max-w-xl animate-fade-in pointer-events-auto"
          >
            {currentItem.aiHook}
          </p>
        )}

        {/* Overview */}
        <p
          key={`overview-${currentItem.id}`}
          className="text-sm md:text-base text-gray-200 line-clamp-3 md:line-clamp-4 leading-relaxed drop-shadow max-w-xl animate-fade-in pointer-events-auto"
        >
          {currentItem.overview}
        </p>

        {/* Action Buttons */}
        <div className="flex items-center space-x-2.5 sm:space-x-3 pt-2 pointer-events-auto">
          {/* If item is requestable (e.g. from TMDB discovery) */}
          {currentItem.status !== 'available' ? (
            <button
              onClick={() => onRequest && onRequest(currentItem)}
              className="flex items-center space-x-1.5 sm:space-x-2 bg-red-600 hover:bg-red-700 text-white font-bold px-4 py-2 sm:px-6 sm:py-2.5 rounded transition-transform active:scale-95 shadow-md text-sm sm:text-base"
            >
              <Download size={18} className="sm:w-5 sm:h-5" />
              <span>
                {currentItem.status === 'requested' || currentItem.status === 'processing'
                  ? 'Requested'
                  : 'Request Download'}
              </span>
            </button>
          ) : (
            <button
              onClick={() => onPlay(currentItem)}
              className="flex items-center space-x-1.5 sm:space-x-2 bg-white text-black hover:bg-neutral-200 font-bold px-4 py-2 sm:px-6 sm:py-2.5 rounded transition-transform active:scale-95 shadow-md text-sm sm:text-base"
            >
              <Play size={18} className="fill-black sm:w-5 sm:h-5" />
              <span>{hasResume ? 'Resume' : 'Play'}</span>
            </button>
          )}

          {/* Restart Button when item has saved progress */}
          {hasResume && (
            <button
              onClick={async () => {
                const restartItem = { ...currentItem, playbackPositionTicks: 0, progressPercent: 0 };
                const targetId = restartItem.playableEpisodeId || (restartItem.type !== 'Series' ? restartItem.id : undefined);
                if (targetId) {
                  await apiFetch('/api/playback/progress', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ itemId: targetId, positionTicks: 0, isPaused: false }),
                  }).catch(() => {});
                }
                onPlay(restartItem);
              }}
              className="flex items-center space-x-1.5 sm:space-x-2 bg-neutral-800/90 hover:bg-neutral-700 text-white font-semibold px-3 sm:px-4 py-2 sm:py-2.5 rounded transition-colors backdrop-blur-sm text-sm sm:text-base border border-neutral-700 shadow-md"
              title="Restart from beginning"
            >
              <RotateCcw size={16} className="sm:w-[18px] sm:h-[18px]" />
              <span>Restart</span>
            </button>
          )}

          {/* More Info Button */}
          <button
            onClick={() => onOpenModal(currentItem)}
            className="flex items-center space-x-1.5 sm:space-x-2 bg-neutral-600/70 hover:bg-neutral-600/90 text-white font-semibold px-3.5 py-2 sm:px-5 sm:py-2.5 rounded transition-colors backdrop-blur-sm text-sm sm:text-base"
          >
            <Info size={18} className="sm:w-5 sm:h-5" />
            <span>More Info</span>
          </button>

          {/* Add to list button */}
          <button
            onClick={async () => {
              const nextState = !inMyList;
              setInMyList(nextState);
              try {
                let res: Response;
                if (nextState) {
                  res = await apiFetch('/api/watchlist', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                      itemId: currentItem.id,
                      title: currentItem.title,
                      type: currentItem.type === 'Series' ? 'Series' : 'Movie',
                      posterUrl: currentItem.posterUrl,
                      year: currentItem.year,
                    }),
                  });
                } else {
                  res = await apiFetch(`/api/watchlist?itemId=${encodeURIComponent(currentItem.id)}`, { method: 'DELETE' });
                }
                if (!res.ok) {
                  setInMyList(!nextState);
                  return;
                }
                window.dispatchEvent(new Event('homestream-watchlist-updated'));
              } catch {
                setInMyList(!nextState);
              }
            }}
            className="p-2 sm:p-2.5 rounded-full border-2 border-gray-400 hover:border-white text-white hover:bg-white/10 transition-colors"
            title={inMyList ? 'Remove from My List' : 'Add to My List'}
          >
            {inMyList ? <Check size={16} className="sm:w-[18px] sm:h-[18px]" /> : <Plus size={16} className="sm:w-[18px] sm:h-[18px]" />}
          </button>
        </div>
      </div>

      {/* Right side floating controls & Carousel Indicators: upper right on mobile to prevent button overlap */}
      <div className="absolute right-4 md:right-12 top-20 sm:top-auto sm:bottom-24 md:bottom-32 z-30 flex flex-col items-end space-y-3 pointer-events-auto">
        {/* Sound toggle & age rating */}
        <div className="flex items-center space-x-3">
          {showVideo && heroTrailerKey && (
            <button
              onClick={toggleMute}
              className="p-2.5 rounded-full border border-white/40 bg-black/40 hover:bg-black/60 text-white backdrop-blur-sm transition-colors"
              title={isMuted ? 'Unmute preview' : 'Mute preview'}
            >
              {isMuted ? <VolumeX size={18} /> : <Volume2 size={18} />}
            </button>
          )}
          {currentItem.rating && (
            <div className="bg-neutral-800/80 border-l-4 border-red-600 px-3 py-1 text-xs font-semibold text-gray-200">
              {currentItem.rating}
            </div>
          )}
        </div>

        {/* 5 Carousel Indicators */}
        {items.length > 1 && (
          <div className="flex items-center space-x-1.5 pt-1">
            {items.map((_, idx) => (
              <button
                key={idx}
                onClick={() => setCurrentIndex(idx)}
                className={`h-1 rounded-full transition-all duration-300 ${
                  currentIndex === idx ? 'w-6 bg-red-600' : 'w-2 bg-neutral-600 hover:bg-neutral-400'
                }`}
                title={`Featured Title ${idx + 1}`}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
