import type { Metadata, Viewport } from "next";
import { JetBrains_Mono, Space_Grotesk } from "next/font/google";
import { ThemeProvider } from "@/components/theme-provider";
import "./globals.css";

const spaceGrotesk = Space_Grotesk({
  variable: "--font-heading",
  subsets: ["latin"],
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Gridlife",
  description:
    "Habits, tasks, and personal finance in one minimal dashboard.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#000000",
};

const THEME_INIT_SCRIPT = `(function(){try{var r=document.documentElement,raw=localStorage.getItem("gridlife-theme"),m="dark";if(raw){var p=JSON.parse(raw),s=p&&p.state;if(s){if(s.mode==="light"||s.mode==="dark"){m=s.mode}else if(typeof s.baseColor==="string"&&s.baseColor.trim().toLowerCase()==="#ffffff"){m="light"}}}r.dataset.theme=m;r.classList.toggle("dark",m==="dark");var meta=document.querySelector('meta[name="theme-color"]');if(meta)meta.setAttribute("content",m==="light"?"#f4f4f6":"#000000")}catch(e){}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${spaceGrotesk.variable} ${jetbrainsMono.variable} dark h-full antialiased`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-full flex flex-col font-sans">
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
