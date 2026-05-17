import type { MetadataRoute } from "next";

export const dynamic = "force-static";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: ["/api/", "/connect/"],
      },
    ],
    sitemap: "https://driped.in/sitemap.xml",
    host: "https://driped.in",
  };
}
