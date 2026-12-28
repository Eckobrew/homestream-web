import React from 'react';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { fetchTvAuth, fetchTvProfiles } from '@/lib/tv-api';
import './tv.css';

export const metadata = {
  title: 'HomeStream TV',
  description: '10-Foot Leanback Interface for Smart TVs',
};

export default async function TvLayout({ children }: { children: React.ReactNode }) {
  const headerList = await headers();
  const pathname = headerList.get('x-pathname') || '';
  const isLoginPage = pathname === '/tv/login';
  const isProfilesPage = pathname === '/tv/profiles';

  const auth = await fetchTvAuth();

  // If external user requires auth and is not yet authenticated, redirect to /tv/login before loading profile data
  if (auth.requiresAuth && !auth.isAuthenticated && !isLoginPage) {
    redirect('/tv/login');
  }

  const profileData = auth.isAuthenticated
    ? await fetchTvProfiles()
    : { profiles: [], needsSetup: false, canSwitchProfile: false, isExternal: !auth.isLocalOrTailscale };

  // If authenticated account has 0 profiles, send to /tv/profiles for First Profile setup
  if (auth.isAuthenticated && profileData.needsSetup && !isLoginPage && !isProfilesPage) {
    redirect('/tv/profiles');
  }

  return (
    <div className="tv-root">
      {/* Top TV Navigation */}
      <header className="tv-header">
        <a href="/tv" className="tv-logo" tabIndex={0}>
          HOMESTREAM <span style={{ fontSize: '13px', color: '#aaaaaa', fontWeight: 'bold' }}>TV</span>
        </a>
        <nav className="tv-nav">
          <a href="/tv" className="tv-nav-link" tabIndex={0}>
            Home
          </a>
          <a href="/tv/tv" className="tv-nav-link" tabIndex={0}>
            TV Shows
          </a>
          <a href="/tv/movies" className="tv-nav-link" tabIndex={0}>
            Movies
          </a>
          <a href="/tv/music" className="tv-nav-link" tabIndex={0}>
            Music
          </a>
          <a href="/tv/youtube" className="tv-nav-link" tabIndex={0}>
            YouTube
          </a>
          <a href="/tv/discover" className="tv-nav-link" tabIndex={0}>
            Discover
          </a>
          <a href="/tv/requested" className="tv-nav-link" tabIndex={0}>
            Requested
          </a>
          <a href="/tv/search" className="tv-nav-link" tabIndex={0}>
            Search
          </a>

          {(auth.isLocalOrTailscale || profileData.canSwitchProfile || profileData.needsSetup) && (
            <a href="/tv/profiles" className="tv-nav-link" tabIndex={0} style={{ backgroundColor: '#2a2a2a' }}>
              Profiles
            </a>
          )}
          {!auth.isLocalOrTailscale && (
            <>
              {auth.user?.name && (
                <span style={{ display: 'inline-flex', alignItems: 'center', color: '#aaaaaa', fontSize: '14px', margin: '0 8px', fontWeight: 'bold' }}>
                  👤 {auth.user.name}
                </span>
              )}
              <form action="/tv/logout" method="POST" style={{ display: 'inline', margin: 0 }}>
                <button type="submit" className="tv-nav-link" tabIndex={0} style={{ backgroundColor: '#4a1515', color: '#ffaaaa', border: 'none', cursor: 'pointer', font: 'inherit' }}>
                  Sign Out
                </button>
              </form>
            </>
          )}

          <a href="/?mode=desktop" className="tv-nav-link" tabIndex={0} style={{ backgroundColor: '#222222', color: '#777777' }}>
            Exit TV
          </a>
        </nav>
      </header>

      {/* Main TV Page Content */}
      <main>{children}</main>

      {/* Embedded ES5 remote control handler for Tizen / Smart TV remotes */}
      <script
        dangerouslySetInnerHTML={{
          __html: `
            (function() {
              window.addEventListener('keydown', function(e) {
                if (e.defaultPrevented) return;
                var code = e.keyCode || e.which;
                // Tizen Return / Back (10009), WebOS Back (461), Esc (27)
                if (code === 10009 || code === 27 || code === 461) {
                  var p = window.location.pathname;
                  if (p.indexOf('/tv/watch/') === 0 || p.indexOf('/tv/music/play') === 0) return;
                  if (p !== '/tv') {
                    e.preventDefault();
                    window.history.back();
                  }
                }
              });

              // Initial focus on first interactive element for D-pad navigation
              window.addEventListener('DOMContentLoaded', function() {
                var first = document.querySelector('a, button, input, [tabindex="0"]');
                if (first && (!document.activeElement || document.activeElement === document.body)) {
                  first.focus();
                }
              });
            })();
          `,
        }}
      />
    </div>
  );
}
