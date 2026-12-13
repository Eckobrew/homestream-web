'use client';

import React, { useEffect } from 'react';
import { Film, Tv, PlaySquare, Home, X, ChevronRight, Server, Music, BookOpen, ShieldCheck } from 'lucide-react';
import { useProfile } from '@/context/ProfileContext';

interface SidebarProps {
  isOpen: boolean;
  onClose: () => void;
  activeLibrary: 'movies' | 'tv' | 'youtube' | 'music' | 'books' | null;
  onSelectLibrary: (lib: 'movies' | 'tv' | 'youtube' | 'music' | 'books' | null) => void;
  canManageIntegrations?: boolean;
  youtubeEnabled?: boolean;
  isAdminActive?: boolean;
  onSelectAdmin?: () => void;
  appName?: string;
}

export const Sidebar: React.FC<SidebarProps> = ({
  isOpen,
  onClose,
  activeLibrary,
  onSelectLibrary,
  canManageIntegrations = false,
  youtubeEnabled = true,
  isAdminActive = false,
  onSelectAdmin,
  appName = 'HomeStream',
}) => {
  const { activeProfile } = useProfile();
  const isKids = Boolean(activeProfile?.isKids);
  // Close on Escape key or '[' hotkey
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  // Lock body scroll on small screens when open
  useEffect(() => {
    if (isOpen) {
      document.body.classList.add('overflow-hidden');
    } else {
      document.body.classList.remove('overflow-hidden');
    }
    return () => document.body.classList.remove('overflow-hidden');
  }, [isOpen]);

  const libraryItems = [
    {
      id: 'movies' as const,
      name: 'Movies',
      description: 'Featured rows, A–Z catalog & genres',
      icon: Film,
      badge: 'Hub',
      color: 'from-blue-600 to-indigo-700',
    },
    {
      id: 'tv' as const,
      name: 'TV Shows',
      description: 'Featured series, A–Z catalog & genres',
      icon: Tv,
      badge: 'Hub',
      color: 'from-purple-600 to-pink-700',
    },
    {
      id: 'music' as const,
      name: 'Music',
      description: 'Personal music library & streaming',
      icon: Music,
      badge: 'Hub',
      color: 'from-emerald-600 to-green-700',
    },
    {
      id: 'youtube' as const,
      name: 'YouTube',
      description: 'Search, stream, subscribe & archive',
      icon: PlaySquare,
      badge: 'Hub',
      color: 'from-red-600 to-rose-700',
    },
    ...(!isKids
      ? [
          {
            id: 'books' as const,
            name: 'Books',
            description: 'Bookshelf, eBook reader & requests',
            icon: BookOpen,
            badge: 'Hub',
            color: 'from-red-600 to-rose-700',
          },
        ]
      : []),
  ];

  return (
    <>
      {/* Dimmed Backdrop Overlay */}
      <div
        className={`fixed inset-0 bg-black/70 backdrop-blur-sm z-40 transition-opacity duration-300 ${
          isOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
        style={{ display: isOpen ? undefined : 'none' }}
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Sliding Sidebar Panel */}
      <aside
        className={`fixed top-0 left-0 bottom-0 w-80 max-w-[85vw] bg-[#121212] border-r border-neutral-800/80 z-50 flex flex-col transform transition-transform duration-300 ease-out shadow-2xl ${
          isOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
        style={{ display: isOpen ? undefined : 'none' }}
        role="dialog"
        aria-hidden={!isOpen}
        inert={!isOpen}
        aria-label="Media Libraries Sidebar"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-neutral-800">
          <div className="flex items-center space-x-2.5">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-tr from-red-600 to-red-800 flex items-center justify-center shadow-lg shadow-red-950/40">
              <span className="font-black text-white text-lg tracking-wider">H</span>
            </div>
            <div>
              <div className="font-extrabold text-white text-base tracking-wide flex items-center space-x-1.5">
                <span>{appName}</span>
              </div>
              <div className="text-[10px] text-neutral-400 uppercase tracking-widest font-semibold flex items-center space-x-1">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                <span>Media Hubs</span>
              </div>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 rounded-full text-neutral-400 hover:text-white hover:bg-neutral-800 transition-colors"
            title="Close sidebar (Esc)"
          >
            <X size={20} />
          </button>
        </div>

        {/* Navigation Content */}
        <div className="flex-1 overflow-y-auto px-4 py-5 space-y-6">
          {/* Main Streaming Feed Button */}
          <div>
            <button
              onClick={() => {
                onSelectLibrary(null);
                onClose();
              }}
              className={`w-full flex items-center justify-between px-4 py-3 rounded-xl transition-all ${
                activeLibrary === null && !isAdminActive
                  ? 'bg-red-600 text-white font-semibold shadow-lg shadow-red-950/40'
                  : 'text-neutral-300 hover:text-white hover:bg-neutral-800/60'
              }`}
            >
              <div className="flex items-center space-x-3">
                <Home size={19} />
                <div className="text-left">
                  <div className="text-sm font-semibold">Home Streaming Feed</div>
                  <div className={`text-[11px] ${activeLibrary === null && !isAdminActive ? 'text-red-100' : 'text-neutral-400'}`}>
                    Netflix-style rows & categories
                  </div>
                </div>
              </div>
              <ChevronRight size={16} className="opacity-70" />
            </button>
          </div>

          {/* Section: A-Z Libraries */}
          <div className="space-y-2">
            <div className="px-2 text-[11px] font-bold uppercase tracking-wider text-neutral-400 flex items-center space-x-1.5">
              <Server size={12} className="text-red-500" />
              <span>Media Hubs</span>
            </div>
            <p className="px-2 text-[11px] text-neutral-400">
              Switch between dedicated Music, Books, and YouTube hubs.
            </p>

            <div className="space-y-1.5 pt-1">
              {libraryItems.filter(item => item.id !== 'youtube' || youtubeEnabled).map((item) => {
                const Icon = item.icon;
                const isSelected = activeLibrary === item.id;

                return (
                  <button
                    key={item.id}
                    onClick={() => {
                      onSelectLibrary(item.id);
                      onClose();
                    }}
                    className={`w-full flex items-center justify-between px-4 py-3.5 rounded-xl transition-all group ${
                      isSelected
                        ? 'bg-neutral-800 text-white border border-red-500/50 shadow-md'
                        : 'text-neutral-300 hover:text-white hover:bg-neutral-800/50 border border-transparent'
                    }`}
                  >
                    <div className="flex items-center space-x-3.5">
                      <div
                        className={`w-9 h-9 rounded-lg flex items-center justify-center transition-transform group-hover:scale-105 ${
                          isSelected
                            ? 'bg-red-600 text-white shadow'
                            : 'bg-neutral-800 text-neutral-300 group-hover:text-white'
                        }`}
                      >
                        <Icon size={19} />
                      </div>
                      <div className="text-left">
                        <div className="text-sm font-bold flex items-center space-x-2">
                          <span>{item.name}</span>
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-neutral-700/80 text-neutral-300 font-mono font-medium">
                            {item.badge}
                          </span>
                        </div>
                        <div className="text-[11px] text-neutral-400 line-clamp-1">
                          {item.description}
                        </div>
                      </div>
                    </div>

                    <ChevronRight
                      size={16}
                      className={`transition-transform duration-200 ${
                        isSelected ? 'text-red-500 translate-x-0.5' : 'text-neutral-400 group-hover:translate-x-0.5'
                      }`}
                    />
                  </button>
                );
              })}
            </div>
          </div>

          {canManageIntegrations && !isKids && activeProfile?.isAdministrator !== false && onSelectAdmin && (
            <div className="space-y-2 pt-2 border-t border-neutral-800/80">
              <div className="px-2 text-[11px] font-bold uppercase tracking-wider text-neutral-400 flex items-center space-x-1.5">
                <ShieldCheck size={12} className="text-red-500" />
                <span>Administration</span>
              </div>
              <button
                onClick={() => {
                  onSelectAdmin();
                  onClose();
                }}
                className={`w-full flex items-center justify-between px-4 py-3.5 rounded-xl transition-all group ${
                  isAdminActive
                    ? 'bg-neutral-800 text-white border border-red-500/50 shadow-md'
                    : 'text-neutral-300 hover:text-white hover:bg-neutral-800/50 border border-transparent'
                }`}
              >
                <div className="flex items-center space-x-3.5">
                  <div
                    className={`w-9 h-9 rounded-lg flex items-center justify-center transition-transform group-hover:scale-105 ${
                      isAdminActive
                        ? 'bg-red-600 text-white shadow'
                        : 'bg-neutral-800 text-neutral-300 group-hover:text-white'
                    }`}
                  >
                    <ShieldCheck size={19} />
                  </div>
                  <div className="text-left">
                    <div className="text-sm font-bold flex items-center space-x-2">
                      <span>Admin</span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-neutral-700/80 text-neutral-300 font-mono font-medium">
                        Server
                      </span>
                    </div>
                    <div className="text-[11px] text-neutral-400 line-clamp-1">
                      Modules, downloads, accounts & profiles
                    </div>
                  </div>
                </div>

                <ChevronRight
                  size={16}
                  className={`transition-transform duration-200 ${
                    isAdminActive ? 'text-red-500 translate-x-0.5' : 'text-neutral-400 group-hover:translate-x-0.5'
                  }`}
                />
              </button>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-neutral-800 bg-[#0e0e0e]/50 space-y-3">
          <a
            href="/tv"
            className="w-full flex items-center justify-between px-3 py-2 rounded-lg bg-neutral-800/80 hover:bg-neutral-700 text-xs text-white font-medium transition"
          >
            <span className="flex items-center space-x-2">
              <Tv size={14} className="text-red-500" />
              <span>Leanback TV Mode (Smart TV / Remote)</span>
            </span>
            <ChevronRight size={14} className="opacity-60" />
          </a>
          <div className="flex items-center justify-between text-xs text-neutral-400">
            <span className="flex items-center space-x-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              <span className="font-medium text-neutral-300">HomeStream Native Server</span>
            </span>
            <span className="text-[10px] text-neutral-400">Press Esc to close</span>
          </div>
        </div>
      </aside>
    </>
  );
};
