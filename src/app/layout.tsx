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
    default: "Driped · Find and cancel forgotten subscriptions",
    template: "%s · Driped",
  },
  description:
    "Driped reads the subscription receipts in your Gmail, lists every recurring charge by its next renewal, and helps you cancel the ones you no longer use.",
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
    title: "Driped",
    description:
      "Driped finds the recurring charges in your inbox and helps you cancel the ones you no longer use.",
    type: "website",
    url: "https://driped.in",
    siteName: "Driped",
    locale: "en_US",
  },
  twitter: {
    card: "summary_large_image",
    title: "Driped",
    description:
      "Driped finds the recurring charges in your inbox and helps you cancel the ones you no longer use.",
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
        "Subscription tracker that finds recurring charges in the receipts already in your inbox.",
      publisher: { "@id": "https://driped.in/#organization" },
      inLanguage: "en",
    },
    {
      "@type": "SoftwareApplication",
      name: "Driped",
      operatingSystem: "Web, Android",
      applicationCategory: "FinanceApplication",
      description:
        "Subscription tracker that finds recurring charges in the receipts already in your inbox.",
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
