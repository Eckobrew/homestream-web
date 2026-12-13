'use client';

import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { MediaItem } from '@/types';
import { observeNearby } from '@/lib/viewport';
import { MediaCard } from './MediaCard';

interface MediaRowProps {
  title: string;
  rowId?: string;
  items: MediaItem[];
  isTop10?: boolean;
  onPlay: (item: MediaItem) => void;
  onOpenModal: (item: MediaItem) => void;
  onRequest?: (item: MediaItem) => void;
}

export const MediaRow = React.memo<MediaRowProps>(({
  title,
  rowId,
  items,
  isTop10 = false,
  onPlay,
  onOpenModal,
  onRequest,
}) => {
  const sectionRef = useRef<HTMLDivElement>(null);
  const [isNearViewport, setIsNearViewport] = useState(false);
  useEffect(() => {
    if (!sectionRef.current) return;
    return observeNearby(sectionRef.current, setIsNearViewport);
  }, [Boolean(items?.length)]);
  const rowRef = useRef<HTMLDivElement>(null);
  const [showLeftArrow, setShowLeftArrow] = useState(false);
  const [showRightArrow, setShowRightArrow] = useState(true);

  const handleScroll = () => {
    if (rowRef.current) {
      const { scrollLeft, scrollWidth, clientWidth } = rowRef.current;
      setShowLeftArrow(scrollLeft > 0);
      setShowRightArrow(scrollLeft < scrollWidth - clientWidth - 10);
    }
  };

  const scroll = (direction: 'left' | 'right') => {
    if (rowRef.current) {
      const { clientWidth } = rowRef.current;
      const scrollAmount = direction === 'left' ? -clientWidth * 0.75 : clientWidth * 0.75;
      rowRef.current.scrollBy({ left: scrollAmount, behavior: 'smooth' });
    }
  };

  if (!items || items.length === 0) return null;

  return (
    <div ref={sectionRef} className="media-row relative group/row my-1 md:my-2 px-4 md:px-12 select-none hover:z-30 transition-all duration-300">
      {/* Row Header */}
      <div className="flex items-center justify-between mb-1 relative z-20">
        <h2 className="text-lg md:text-xl font-bold text-white tracking-wide hover:text-red-500 cursor-pointer transition-colors">
          {title}
        </h2>
      </div>

      {/* Row Container with negative margin so rows maintain compact spacing */}
      <div className="media-row-container relative -my-24 md:-my-28 pointer-events-none">
        {/* Left Arrow Button */}
        {showLeftArrow && (
          <button
            onClick={() => scroll('left')}
            className="absolute left-0 top-1/2 -translate-y-1/2 z-30 w-10 md:w-12 h-28 md:h-36 bg-black/75 hover:bg-black/95 text-white flex items-center justify-center opacity-0 group-hover/row:opacity-100 transition-opacity duration-300 rounded-r shadow-2xl pointer-events-auto"
            aria-label="Scroll Left"
          >
            <ChevronLeft size={32} />
          </button>
        )}

        {/* Scrollable Track: py-28 md:py-32 provides 112px-128px vertical clearance so popup hover previews never get cut off */}
        <div
          ref={rowRef}
          onScroll={handleScroll}
          className="media-row-track flex items-center space-x-2 md:space-x-3 overflow-x-auto no-scrollbar scroll-smooth py-28 md:py-32 px-3 md:px-8 pointer-events-none"
        >
          {isNearViewport ? items.map((item, index) => (
            <DeferredCard key={`${item.id}-${index}`} item={item} rowId={rowId || title}
              rankNumber={isTop10 ? index + 1 : undefined} isFirst={index === 0} isLast={index === items.length - 1}
              onPlay={onPlay} onOpenModal={onOpenModal} onRequest={onRequest} />
          )) : items.map((item, index) => <div key={`${item.id}-${index}`} aria-hidden="true" className={isTop10
            ? 'shrink-0 w-44 sm:w-48 md:w-60 h-48 sm:h-[216px] md:h-[264px] rounded bg-neutral-900'
            : 'shrink-0 w-48 sm:w-56 md:w-64 aspect-video rounded bg-neutral-900'} />)}
          {/* End spacer so the last card has ample clearance for hover card expansion */}
          <div className="w-20 md:w-32 shrink-0 pointer-events-none" />
        </div>

        {/* Right Arrow Button */}
        {showRightArrow && (
          <button
            onClick={() => scroll('right')}
            className="absolute right-0 top-1/2 -translate-y-1/2 z-30 w-10 md:w-12 h-28 md:h-36 bg-black/75 hover:bg-black/95 text-white flex items-center justify-center opacity-0 group-hover/row:opacity-100 transition-opacity duration-300 rounded-l shadow-2xl pointer-events-auto"
            aria-label="Scroll Right"
          >
            <ChevronRight size={32} />
          </button>
        )}
      </div>
    </div>
  );
});

function DeferredCard(props: React.ComponentProps<typeof MediaCard>) {
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (!ref.current) return;
    return observeNearby(ref.current, setNear);
  }, []);
  return <div ref={ref} className="shrink-0 pointer-events-auto">
    {near ? <MediaCard {...props} /> : <div aria-hidden="true" className={props.rankNumber
      ? 'w-44 sm:w-48 md:w-60 h-48 sm:h-[216px] md:h-[264px] rounded bg-neutral-900'
      : 'w-48 sm:w-56 md:w-64 aspect-video rounded bg-neutral-900'} />}
  </div>;
}
