import type { MetadataRoute } from "next";

export const dynamic = "force-static";

const SITE = "https://driped.in";

const lastModified = new Date();

const ROUTES: { path: string; priority: number; changeFrequency: MetadataRoute.Sitemap[number]["changeFrequency"] }[] = [
  { path: "/", priority: 1.0, changeFrequency: "weekly" },
  { path: "/onboarding", priority: 0.8, changeFrequency: "monthly" },
  { path: "/connect", priority: 0.6, changeFrequency: "monthly" },
  { path: "/download", priority: 0.8, changeFrequency: "monthly" },
  { path: "/analytics", priority: 0.7, changeFrequency: "weekly" },
  { path: "/categories", priority: 0.7, changeFrequency: "weekly" },
  { path: "/forecast", priority: 0.7, changeFrequency: "weekly" },
  { path: "/payments", priority: 0.7, changeFrequency: "weekly" },
  { path: "/savings", priority: 0.7, changeFrequency: "weekly" },
  { path: "/subscriptions", priority: 0.7, changeFrequency: "weekly" },
  { path: "/profile", priority: 0.4, changeFrequency: "monthly" },
];

export default function sitemap(): MetadataRoute.Sitemap {
  return ROUTES.map(({ path, priority, changeFrequency }) => ({
    url: `${SITE}${path}`,
    lastModified,
    changeFrequency,
    priority,
  }));
}
