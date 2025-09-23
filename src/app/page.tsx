"use client";

import React, {
  useEffect,
  useMemo,
  useRef,
  useState,
  useLayoutEffect,
} from "react";
import {
  Loader2,
  Send,
  Map as MapIcon,
  Wand2,
  FileJson,
  Play,
  Settings2,
  Sun,
  Moon,
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

// === Config ===
const API_BASE =
  (typeof window !== "undefined" && (window as any).AUTOMAP_API_BASE) ||
  (process.env.NEXT_PUBLIC_AUTOMAP_API_BASE as string) ||
  ""; // same-origin by default

// === Types ===
type Role = "user" | "assistant" | "system";

type MapSpec = {
  task: "choropleth" | "proportional_symbols" | "heatmap" | "dot_density";
  dataset: {
    theme: string;
    feature_type: "city" | "admin" | "grid";
    location: {
      type: "region_name" | "bbox" | "epsg_code";
      value: string | number[];
    };
  };
  filters: {
    field: string;
    op: "=" | "!=" | ">" | ">=" | "<" | "<=";
    value: any;
  }[];
  aggregation?:
  | {
    group_by: string;
    measure: string;
    stat: "sum" | "mean" | "median" | "min" | "max";
  }
  | null;
  styling: {
    classification?: "quantile" | "jenks" | "equal_interval" | null;
    classes?: number | null;
    palette?: string | null;
    symbol?:
    | {
      type: "circle";
      size_field?: string | null;
      min?: number | null;
      max?: number | null;
    }
    | null;
  };
  labels?: { field: string; show: boolean } | null;
  output: { type: "png" | "vector"; width: number; height: number; crs: string };
};

// === Theme utilities ===
function applyThemeClass(theme: "light" | "dark") {
  const root = document.documentElement;
  if (theme === "dark") root.classList.add("dark");
  else root.classList.remove("dark");
  try {
    localStorage.setItem("theme", theme);
  } catch { }
}

function getInitialTheme(): "light" | "dark" {
  try {
    const saved = localStorage.getItem("theme");
    if (saved === "light" || saved === "dark") return saved;
  } catch { }
  if (typeof window !== "undefined" && window.matchMedia) {
    return window.matchMedia("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light";
  }
  return "light";
}

function ThemeToggle({
  theme,
  setTheme,
}: {
  theme: "light" | "dark";
  setTheme: (t: "light" | "dark") => void;
}) {
  return (
    <button
      onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
      className="inline-flex items-center gap-2 px-2 py-1.5 rounded-lg border text-xs
                 border-neutral-200 hover:bg-neutral-100
                 dark:border-neutral-700 dark:hover:bg-neutral-700"
      title="Toggle theme"
    >
      {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
      <span className="hidden sm:inline">
        {theme === "dark" ? "Light" : "Dark"} mode
      </span>
    </button>
  );
}

// === Chat message bubble ===
function Bubble({ role, children }: { role: Role; children: React.ReactNode }) {
  const isUser = role === "user";
  return (
    <div className={`w-full flex ${isUser ? "justify-end" : "justify-start"}`}>
      <div
        className={`max-w-[780px] rounded-2xl px-4 py-3 shadow-sm text-sm leading-6
        ${isUser
            ? "bg-black text-white dark:bg-white dark:text-black"
            : "bg-white border text-neutral-900 dark:bg-neutral-800 dark:border-neutral-700 dark:text-neutral-100"
          }`}
      >
        {children}
      </div>
    </div>
  );
}

// === Copy button ===
function CopyBtn({ text }: { text: string }) {
  return (
    <button
      className="px-2 py-1 rounded bg-neutral-200 hover:bg-neutral-300 text-xs
                 dark:bg-neutral-700 dark:hover:bg-neutral-600 dark:text-neutral-100"
      onClick={() => navigator.clipboard.writeText(text)}
      title="Copy"
    >
      Copy
    </button>
  );
}

export default function Home() {
  // Theme state
  const [theme, setTheme] = useState<"light" | "dark">("light");
  useEffect(() => {
    const initial = getInitialTheme();
    setTheme(initial);
    applyThemeClass(initial);

    let saved: string | null = null;
    try {
      saved = localStorage.getItem("theme");
    } catch { }
    if (!saved && window.matchMedia) {
      const mql = window.matchMedia("(prefers-color-scheme: dark)");
      const handler = (e: MediaQueryListEvent) => {
        const next = e.matches ? "dark" : "light";
        setTheme(next);
        applyThemeClass(next);
      };
      mql.addEventListener("change", handler);
      return () => mql.removeEventListener("change", handler);
    }
  }, []);

  useEffect(() => {
    applyThemeClass(theme);
  }, [theme]);

  // Chat state
  const [messages, setMessages] = useState<{ role: Role; content: string }[]>([
    {
      role: "assistant",
      content:
        "Hi! Tell me the map you want. I can also answer GIS questions. Try: **Create a map showing the population density of major cities in California.**",
    },
  ]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  // MapSpec + render side panel state
  const [mapspec, setMapspec] = useState<MapSpec | null>(null);
  const [renderResp, setRenderResp] = useState<any>(null);
  const [renderBusy, setRenderBusy] = useState(false);
  const prettySpec = useMemo(
    () => (mapspec ? JSON.stringify(mapspec, null, 2) : ""),
    [mapspec]
  );

  useEffect(() => {
    scrollRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, busy]);

  // === NEW: composer height measurement to offset the scroller ===
  const composerRef = useRef<HTMLDivElement>(null);
  const [composerH, setComposerH] = useState(0);
  useLayoutEffect(() => {
    function measure() {
      setComposerH(composerRef.current?.offsetHeight ?? 0);
    }
    measure();
    const ro =
      "ResizeObserver" in window
        ? new ResizeObserver(measure)
        : null;
    if (ro && composerRef.current) ro.observe(composerRef.current);
    window.addEventListener("resize", measure);
    return () => {
      window.removeEventListener("resize", measure);
      ro?.disconnect();
    };
  }, []);

  // --- API calls ---
  async function callExplain(q: string) {
    const r = await fetch(`${API_BASE}/gis-explain`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ q }),
    });
    if (!r.ok) throw new Error(await r.text());
    const data = await r.json();
    return (data.answer_markdown || data.answer || "").toString();
  }

  async function callParse(prompt: string) {
    const r = await fetch(`${API_BASE}/parse`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt }),
    });
    const txt = await r.text();
    if (!r.ok) throw new Error(txt);
    return JSON.parse(txt) as MapSpec;
  }

  async function callRender(spec: MapSpec) {
    const r = await fetch(`${API_BASE}/render`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(spec),
    });
    const txt = await r.text();
    try {
      return JSON.parse(txt);
    } catch {
      return txt;
    }
  }

  // Command router
  async function onSend() {
    const q = input.trim();
    if (!q) return;
    setInput("");
    setMessages((m) => [...m, { role: "user", content: q }]);
    setBusy(true);
    try {
      if (q.startsWith("/parse ")) {
        const ask = q.replace(/^\/parse\s+/, "");
        const spec = await callParse(ask);
        setMapspec(spec);
        setMessages((m) => [
          ...m,
          {
            role: "assistant",
            content:
              "Parsed a MapSpec for that prompt. → Open the MapSpec panel to inspect or click **Render**.",
          },
        ]);
      } else if (q === "/render") {
        if (!mapspec) {
          setMessages((m) => [
            ...m,
            {
              role: "assistant",
              content: "No MapSpec yet. Use `/parse <your map prompt>` first.",
            },
          ]);
        } else {
          setRenderBusy(true);
          const resp = await callRender(mapspec);
          setRenderResp(resp);
          setMessages((m) => [
            ...m,
            { role: "assistant", content: "Render completed. See **Render panel**." },
          ]);
          setRenderBusy(false);
        }
      } else {
        const ans = await callExplain(q);
        setMessages((m) => [...m, { role: "assistant", content: ans }]);
      }
    } catch (e: any) {
      setMessages((m) => [...m, { role: "assistant", content: `❌ ${e.message}` }]);
    } finally {
      setBusy(false);
    }
  }

  function KeySend(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      onSend();
    }
  }

  return (
    <div className="min-h-screen bg-neutral-50 text-neutral-900 dark:bg-neutral-900 dark:text-neutral-100">
      {/* Top bar */}
      <div
        className="sticky top-0 z-10 border-b bg-white/80 backdrop-blur supports-[backdrop-filter]:bg-white/60
                   border-neutral-200
                   dark:bg-neutral-900/80 dark:supports-[backdrop-filter]:bg-neutral-900/60 dark:border-neutral-800"
      >
        <div className="mx-auto max-w-6xl px-4 h-14 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="p-1.5 rounded-xl bg-black text-white dark:bg-white dark:text-black">
              <MapIcon className="w-4 h-4" />
            </div>
            <span className="font-semibold">Automap</span>
            <span
              className="text-xs px-2 py-0.5 border rounded ml-2
                         border-neutral-300
                         dark:border-neutral-700"
            >
              GIS Copilot
            </span>
          </div>
          <div className="flex items-center gap-3">
            <div className="text-xs text-neutral-500 dark:text-neutral-400">
              API: <code>{API_BASE || "same-origin"}</code>
            </div>
            <ThemeToggle theme={theme} setTheme={setTheme} />
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-6xl grid grid-cols-1 lg:grid-cols-[1fr_360px] gap-4 px-4 py-4">
        {/* Chat column */}
        <div className="relative flex flex-col gap-4">
          {/* Tips card */}
          <div
            className="hidden md:block border rounded-2xl bg-white p-4 text-sm text-neutral-600
                       border-neutral-200
                       dark:bg-neutral-800 dark:border-neutral-700 dark:text-neutral-300"
          >
            <div className="flex items-center gap-2 font-medium text-neutral-800 dark:text-neutral-100">
              <Wand2 className="w-4 h-4" /> Try these:
            </div>
            <div className="mt-2 grid sm:grid-cols-2 gap-2">
              {[
                "What CRS should I use to compute area in California?",
                "/parse Create a map showing the population density of major cities in California.",
                "/parse Map total population of cities in Japan as proportional circles",
                "/render",
              ].map((t) => (
                <button
                  key={t}
                  className="px-3 py-2 rounded-xl border text-left
                             border-neutral-200 hover:bg-neutral-50
                             dark:border-neutral-700 dark:hover:bg-neutral-700"
                  onClick={() => setInput(t)}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>

          {/* Messages */}
          <div
            className="flex flex-col gap-3 overflow-y-auto"
            style={{ paddingBottom: Math.max(12, composerH - 48), scrollPaddingBottom: Math.max(12, composerH - 48) }}
          >
            {messages.map((m, i) => (
              <Bubble key={i} role={m.role}>
                {m.role === "assistant" ? (
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>
                    {m.content.replace(/(^|[^\n])\n(#+\s)/g, "$1\n\n$2")}
                  </ReactMarkdown>
                ) : (
                  m.content
                )}
              </Bubble>
            ))}
            {busy && (
              <div className="flex items-center gap-2 text-sm text-neutral-500 dark:text-neutral-400">
                <Loader2 className="w-4 h-4 animate-spin" /> thinking…
              </div>
            )}
            <div ref={scrollRef} />
          </div>

          {/* Composer */}
          <div ref={composerRef} className="sticky bottom-0 z-20">
            {/* soft fade so bubbles don't peek under */}
            <div className="-mb-2 bg-white dark:bg-neutral-900">
              <div
                className="relative mx-auto max-w-3xl bg-white border rounded-2xl shadow-sm
                         border-neutral-200
                         dark:bg-neutral-800 dark:border-neutral-700"
              >
                <textarea
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={KeySend}
                  rows={3}
                  placeholder="Send a message…  (use /parse <map prompt> or /render)"
                  className="w-full resize-none rounded-2xl p-3 mb-4 outline-none
                           placeholder:text-neutral-400
                           bg-transparent text-neutral-900
                           dark:text-neutral-100 dark:placeholder:text-neutral-500"
                />
                <div className="flex items-center justify-between px-3 pb-2">
                  <div className="text-xs text-neutral-500 dark:text-neutral-400">
                    Shift+Enter for newline
                  </div>
                  <button
                    onClick={onSend}
                    disabled={busy || !input.trim()}
                    className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg
                             bg-black text-white disabled:opacity-50
                             dark:bg-white dark:text-black"
                  >
                    <Send className="w-4 h-4" /> Send
                  </button>
                </div>
              </div>
            </div>

          </div>
        </div>

        {/* Side panel */}
        <aside
          className="space-y-4 lg:sticky lg:top-16 self-start
                     max-h-[calc(100vh-4rem)] overflow-y-auto"
        >
          {/* MapSpec panel */}
          <div
            className="border rounded-2xl bg-white p-4
                       border-neutral-200
                       dark:bg-neutral-800 dark:border-neutral-700"
          >
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2 font-medium">
                <FileJson className="w-4 h-4" /> MapSpec
              </div>
              {prettySpec && (
                <button
                  className="text-xs px-2 py-1 rounded border
                             border-neutral-200 hover:bg-neutral-100
                             dark:border-neutral-700 dark:hover:bg-neutral-700"
                  onClick={() => navigator.clipboard.writeText(prettySpec)}
                >
                  Copy
                </button>
              )}
            </div>
            {mapspec ? (
              <div className="text-sm space-y-2">
                <div
                  className="text-xs bg-neutral-100 rounded p-2 overflow-auto max-h-64
                             dark:bg-neutral-900/60"
                >
                  <pre className="whitespace-pre-wrap">{prettySpec}</pre>
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <span className="font-medium">Task:</span> {mapspec.task}
                  </div>
                  <div>
                    <span className="font-medium">Theme:</span> {mapspec.dataset.theme}
                  </div>
                  <div>
                    <span className="font-medium">Feature:</span>{" "}
                    {mapspec.dataset.feature_type}
                  </div>
                  <div>
                    <span className="font-medium">CRS:</span> {mapspec.output.crs}
                  </div>
                </div>
                <div className="flex gap-2 pt-2">
                  <button
                    className="px-3 py-1.5 rounded bg-blue-600 text-white
                               hover:brightness-95
                               dark:bg-blue-500"
                    onClick={async () => {
                      setRenderBusy(true);
                      const resp = await callRender(mapspec);
                      setRenderResp(resp);
                      setRenderBusy(false);
                    }}
                  >
                    {renderBusy ? (
                      <span className="inline-flex items-center gap-2">
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Rendering…
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-2">
                        <Play className="w-4 h-4" />
                        Render
                      </span>
                    )}
                  </button>
                </div>
              </div>
            ) : (
              <div className="text-sm text-neutral-500 dark:text-neutral-400">
                Use <code>/parse &lt;your map prompt&gt;</code> to create a MapSpec here.
              </div>
            )}
          </div>

          {/* Render response panel */}
          <div
            className="border rounded-2xl bg-white p-4
             border-neutral-200
             dark:bg-neutral-800 dark:border-neutral-700"
          >
            <div className="flex items-center gap-2 font-medium mb-2">
              <Play className="w-4 h-4" /> Render response
            </div>

            {!renderResp ? (
              <div className="text-sm text-neutral-500 dark:text-neutral-400">
                Run <code>/render</code> or click Render in MapSpec panel.
              </div>
            ) : "image_png_base64" in renderResp ? (
              <div className="space-y-3">
                <div className="rounded-xl overflow-hidden border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-900/40">
                  <img
                    src={`data:image/png;base64,${renderResp.image_png_base64}`}
                    alt="Rendered map"
                    className="w-full h-auto block"
                  />
                </div>

                {/* Meta + Download */}
                <div className="flex items-center justify-between text-xs text-neutral-600 dark:text-neutral-300">
                  <div className="space-x-2">
                    <span className="font-medium">Task:</span>
                    <span>{renderResp?.meta?.task || "n/a"}</span>
                    <span className="font-medium ml-3">CRS:</span>
                    <span>{renderResp?.meta?.crs || "n/a"}</span>
                    <span className="font-medium ml-3">Size:</span>
                    <span>
                      {renderResp?.meta?.width}×{renderResp?.meta?.height}
                    </span>
                  </div>
                  <a
                    href={`data:image/png;base64,${renderResp.image_png_base64}`}
                    download={`automap_${Date.now()}.png`}
                    className="px-2 py-1 rounded border text-xs
                     border-neutral-300 hover:bg-neutral-50
                     dark:border-neutral-600 dark:hover:bg-neutral-700"
                  >
                    Save PNG
                  </a>
                </div>
              </div>
            ) : typeof renderResp === "string" ? (
              <div
                className="text-xs bg-neutral-100 rounded p-2 overflow-auto max-h-72
                 dark:bg-neutral-900/60"
              >
                {renderResp}
              </div>
            ) : (
              <div
                className="text-xs bg-neutral-100 rounded p-2 overflow-auto max-h-72
                 dark:bg-neutral-900/60"
              >
                <pre>{JSON.stringify(renderResp, null, 2)}</pre>
              </div>
            )}
          </div>

          {/* Settings/help */}
          <div
            className="border rounded-2xl bg-white p-4 text-xs text-neutral-600 space-y-2
                       border-neutral-200
                       dark:bg-neutral-800 dark:border-neutral-700 dark:text-neutral-300"
          >
            <div className="flex items-center gap-2 font-medium text-neutral-800 dark:text-neutral-100">
              <Settings2 className="w-4 h-4" /> Tips
            </div>
            <ul className="list-disc pl-4 space-y-1">
              <li>
                Set <code>NEXT_PUBLIC_AUTOMAP_API_BASE</code> to point at your FastAPI.
              </li>
              <li>
                Use <code>/parse</code> to create a MapSpec, then <code>/render</code> to call
                the renderer.
              </li>
              <li>Plain messages go to the GIS explainer.</li>
            </ul>
          </div>
        </aside>
      </div>
    </div>
  );
}