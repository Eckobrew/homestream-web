import Script from 'next/script';
import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { ProfileProvider } from "@/context/ProfileContext";
import { ProfileSelectorModal } from "@/components/ProfileSelectorModal";
import { PwaRegistrar } from "@/components/PwaRegistrar";

const geistSans = localFont({
  src: "./fonts/GeistVF.woff",
  variable: "--font-geist-sans",
  weight: "100 900",
});
const geistMono = localFont({
  src: "./fonts/GeistMonoVF.woff",
  variable: "--font-geist-mono",
  weight: "100 900",
});

const siteUrl = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';
const appName = process.env.APP_NAME || process.env.NEXT_PUBLIC_APP_NAME || 'HomeStream';

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: `${appName} - Modern Self-Hosted Streaming Client`,
    template: `%s | ${appName}`,
  },
  description: `A modern self-hosted streaming web companion with TMDB discovery, automated Radarr/Sonarr/qBittorrent requests, multi-profile continue watching, and Google Cast.`,
  keywords: [
    appName,
    ...(appName !== "HomeStream" ? ["HomeStream"] : []),
    "TMDB",
    "Radarr",
    "Sonarr",
    "Streaming Client",
    "Self-Hosted",
    "Chromecast",
    "Movies",
    "TV Shows",
    "Media Server",
    "Music Streaming",
    "eBooks",
    "YouTube Archive",
    "SyncPlay",
    "Native Media Server",
  ],
  authors: [{ name: appName }],
  creator: appName,
  publisher: appName,
  formatDetection: {
    email: false,
    address: false,
    telephone: false,
  },
  alternates: {
    canonical: siteUrl,
  },
  openGraph: {
    title: `${appName} - Modern Self-Hosted Streaming Client`,
    description: "Watch your personal movie and TV collection with multi-profile continue watching, Chromecast support, and 1-click media requests.",
    url: siteUrl,
    siteName: appName,
    locale: "en_US",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: `${appName} - Modern Self-Hosted Streaming Client`,
    description: "Watch your personal movie and TV collection with multi-profile continue watching and Chromecast support.",
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: 'any' },
      { url: '/icons/icon-192x192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icons/icon-512x512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: [
      { url: '/icons/apple-touch-icon.png', sizes: '180x180', type: 'image/png' },
    ],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: appName,
  },
};

export const viewport: Viewport = {
  themeColor: '#141414',
};

const rawCastAppId = process.env.NEXT_PUBLIC_CAST_RECEIVER_APP_ID || '';
const castReceiverAppId = /^[A-Fa-f0-9]{8}$/.test(rawCastAppId) ? rawCastAppId : 'CC1AD845';

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark bg-[#141414]">
      <head>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              "@context": "https://schema.org",
              "@graph": [
                {
                  "@type": "WebSite",
                  "@id": `${siteUrl}/#website`,
                  "url": siteUrl,
                  "name": "HomeStream",
                  "description": "Modern Self-Hosted Streaming Client and Media Hub",
                  "potentialAction": {
                    "@type": "SearchAction",
                    "target": `${siteUrl}/?search={search_term_string}`,
                    "query-input": "required name=search_term_string",
                  },
                },
                {
                  "@type": "SoftwareApplication",
                  "@id": `${siteUrl}/#software`,
                  "name": appName,
                  "applicationCategory": "EntertainmentApplication",
                  "operatingSystem": "Web, Android, iOS, ChromeOS",
                  "offers": {
                    "@type": "Offer",
                    "price": "0",
                    "priceCurrency": "USD",
                  },
                },
              ],
            }),
          }}
        />
        <script
          dangerouslySetInnerHTML={{
            __html: `
              window['__onGCastApiAvailable'] = function(isAvailable) {
                if (isAvailable && window.cast && window.cast.framework) {
                  window.__castFrameworkReady = true;
                  try {
                    window.cast.framework.CastContext.getInstance().setOptions({
                      receiverApplicationId: ${JSON.stringify(castReceiverAppId)},
                      autoJoinPolicy: 'origin_scoped'
                    });
                  } catch (e) {
                    console.warn('[Cast SDK] setOptions error:', e);
                  }
                }
              };
            `,
          }}
        />
      </head>
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased bg-[#141414] text-white`}
        style={{ backgroundColor: '#141414', color: '#ffffff' }}
      >
        <Script
          src="https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1"
          strategy="lazyOnload"
        />
        <ProfileProvider>
          <PwaRegistrar />
          {children}
          <ProfileSelectorModal />
        </ProfileProvider>
      </body>
    </html>
  );
}
