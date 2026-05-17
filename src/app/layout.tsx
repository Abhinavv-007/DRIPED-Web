import type { Metadata } from "next";
import { Inter, JetBrains_Mono, Space_Grotesk } from "next/font/google";
import "./globals.css";
import { Providers } from "@/components/providers";

const inter = Inter({
  variable: "--font-sans",
  subsets: ["latin"],
});

const spaceGrotesk = Space_Grotesk({
  variable: "--font-heading",
  subsets: ["latin"],
  weight: ["500", "600", "700"],
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  // Resolve relative metadata URLs (icon.png, opengraph-image.png, …) against
  // the production origin so social previews + favicons work in static export.
  metadataBase: new URL("https://driped.in"),
  title: {
    default: "Driped — Stop the Drip | Subscription Tracker & Cancel Helper",
    template: "%s · Driped",
  },
  description:
    "Driped scans your inbox to surface every recurring subscription charge, lines them up by next-charge date, and helps you cancel the ones you don't need. Privacy-first, on-device parsing.",
  keywords: [
    "subscription tracker",
    "cancel subscriptions",
    "recurring charges",
    "find forgotten subscriptions",
    "stop the drip",
    "driped",
    "driped.in",
    "subscription manager",
    "save money on subscriptions",
    "gmail subscription scanner",
  ],
  applicationName: "Driped",
  authors: [{ name: "Abhinav Raj", url: "https://abhnv.in/" }],
  creator: "Abhinav Raj",
  publisher: "Driped",
  category: "Finance",
  alternates: {
    canonical: "/",
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
      "max-video-preview": -1,
    },
  },
  openGraph: {
    title: "Driped — Stop the Drip",
    description:
      "Catch the drip. Cut the bills. Driped finds every recurring charge in your inbox and helps you cancel the ones you don't need.",
    type: "website",
    url: "https://driped.in",
    siteName: "Driped",
    locale: "en_US",
  },
  twitter: {
    card: "summary_large_image",
    title: "Driped — Stop the Drip",
    description:
      "Catch the drip. Cut the bills. Driped finds every recurring charge in your inbox and helps you cancel the ones you don't need.",
    site: "@Abhnv8",
    creator: "@Abhnv8",
  },
};

const structuredData = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": "https://driped.in/#organization",
      name: "Driped",
      url: "https://driped.in/",
      logo: "https://driped.in/icon.png",
      founder: {
        "@type": "Person",
        name: "Abhinav Raj",
        url: "https://abhnv.in/",
      },
      sameAs: [
        "https://github.com/Abhinavv-007/DRIPED-Web",
        "https://x.com/Abhnv8",
        "https://www.linkedin.com/in/abhnv07/",
      ],
    },
    {
      "@type": "WebSite",
      "@id": "https://driped.in/#website",
      url: "https://driped.in/",
      name: "Driped",
      description:
        "Driped finds every recurring charge in your inbox and helps you cancel the ones you don't need.",
      publisher: { "@id": "https://driped.in/#organization" },
      inLanguage: "en",
    },
    {
      "@type": "SoftwareApplication",
      name: "Driped",
      operatingSystem: "Web, Android",
      applicationCategory: "FinanceApplication",
      description:
        "Subscription tracker that finds every recurring charge in your inbox. Privacy-first, on-device parsing with optional AI fallback.",
      url: "https://driped.in/",
      offers: {
        "@type": "Offer",
        price: "0",
        priceCurrency: "USD",
      },
    },
  ],
};

const themeScript = `
  (function() {
    try {
      var data = JSON.parse(localStorage.getItem('driped-app') || '{}');
      var theme = data && data.state && data.state.theme;
      if (theme === 'dark') document.documentElement.classList.add('dark');
      else document.documentElement.classList.remove('dark');
    } catch (e) {}
  })();
`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${inter.variable} ${spaceGrotesk.variable} ${jetbrainsMono.variable} h-full antialiased`}
      data-scroll-behavior="smooth"
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
        />
      </head>
      <body className="min-h-full flex flex-col bg-background text-foreground">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
