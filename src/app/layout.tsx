import type { Metadata, Viewport } from "next";
import "./globals.css";
import { PwaInstall } from "@/components/PwaInstall";
import { getLocale, t } from "@/lib/i18n";

export const metadata: Metadata = {
  title: "SakhiSetu",
  description: "Bulk work for Self-Help Groups, shared fairly and paid openly.",
  applicationName: "SakhiSetu",
  appleWebApp: { capable: true, title: "SakhiSetu", statusBarStyle: "default" },
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: "/icons/apple-touch-icon.png",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#FBF9F4",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale();
  return (
    <html lang={locale}>
      <head>
        {/* Must be a real head link: Chrome ignores a manifest tag streamed into
            the body, which is where dynamic-page metadata ends up. */}
        <link rel="manifest" href="/manifest.webmanifest" />
        <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Instrument+Sans:wght@400;500;600;700&family=Manrope:wght@600;700&family=Noto+Sans+Devanagari:wght@400;500;600;700&family=Noto+Sans+Kannada:wght@400;500;600;700&family=Source+Code+Pro:wght@500&display=swap"
          rel="stylesheet"
        />
        <link
          href="https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:opsz,wght,FILL,GRAD@24,400,0,0&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>
        <a className="skip-link" href="#main">
          {t(locale, "common.skipToContent")}
        </a>
        {children}
        <PwaInstall label={t(locale, "common.install")} />
      </body>
    </html>
  );
}
