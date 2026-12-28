import {
  ArrowUpRight,
  Banknote,
  Bot,
  CheckCircle2,
  CircleAlert,
  Container,
  Cpu,
  FolderOpen,
  Landmark,
  Moon,
  RefreshCw,
  Sun,
} from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../../api/client";
import { v1, type Readiness } from "../../api/v1";
import { REASON, isTransient } from "../../ide/execution";
import { useDisplayPrefs } from "../../theme/prefs";
import { BrandMark } from "./TitleBar";
import { ProjectImports, projectLink } from "./ProjectsDialog";

const recentKey = "ide.recentProjects";
type Recent = { id: string; name: string };
function readRecent(): Recent[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(recentKey) ?? "[]");
    return Array.isArray(saved)
      ? saved.filter((p) => p && typeof p.name === "string" && typeof p.id === "string").slice(0, 5)
      : [];
  } catch {
    return [];
  }
}
export function rememberProject(id: string, name: string) {
  try {
    localStorage.setItem(
      recentKey,
      JSON.stringify([{ id, name }, ...readRecent().filter((p) => p.id !== id)].slice(0, 5)),
    );
  } catch {
    /* A full or disabled local store should not prevent opening the editor. */
  }
}

const samples = [
  {
    id: "payroll",
    name: "Payroll sample",
    icon: Banknote,
    detail: "Tax slabs, payslips and Form 16",
  },
  {
    id: "banking",
    name: "Banking sample",
    icon: Landmark,
    detail: "Accounts, withdrawals and statements",
  },
];
/** Each picture is taken in both themes. */
const guides = [
  {
    title: "Trace a change",
    detail: "See which programs use TAXSLAB.cpy.",
    href: "/?project=payroll&start=impact",
    image: {
      light: new URL("../../../../../docs/images/impact-light.png", import.meta.url).href,
      dark: new URL("../../../../../docs/images/impact-dark.png", import.meta.url).href,
    },
  },
  {
    title: "Ask for an edit",
    detail: "Open WITHDRAW.cbl with the AI assistant.",
    href: "/?project=banking&start=ask",
    image: {
      light: new URL("../../../../../docs/images/welcome-edit-light.png", import.meta.url).href,
      dark: new URL("../../../../../docs/images/welcome-edit-dark.png", import.meta.url).href,
    },
  },
  {
    title: "Compare results",
    detail: "Load and validate the payroll sample to see what changed.",
    href: "/?project=payroll&start=compare",
    image: {
      light: new URL("../../../../../docs/images/welcome-compare-light.png", import.meta.url).href,
      dark: new URL("../../../../../docs/images/welcome-compare-dark.png", import.meta.url).href,
    },
  },
];

function Setup() {
  const [attempt, retry] = useState(0);
  const [status, setStatus] = useState<Readiness | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    setFailed(false);
    setStatus(null);
    void v1
      .readiness()
      .then((r) => {
        if (active) setStatus(r);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [attempt]);
  const ready = status?.isolatedRunnerOperational ?? status?.aiGeneratedExecution;
  const dockerFix =
    status?.dockerAvailable === false
      ? "Start Docker and check again."
      : isTransient(status)
        ? "Wait a moment and check again."
        : "Run pnpm setup:runner and restart the server.";
  const rows = status
    ? [
        {
          icon: Bot,
          name: "AI assistant",
          value: status.configured ? "Configured" : "Key missing",
          fix: status.configured
            ? null
            : "Set the provider API key in .env and restart the server.",
        },
        {
          icon: Container,
          name: "Docker runner",
          value: ready ? "Ready" : "Unavailable",
          fix: ready
            ? null
            : [status.reason && REASON[status.reason], dockerFix].filter(Boolean).join(" "),
        },
        {
          icon: Cpu,
          name: "GnuCOBOL",
          value: status.compilerAvailable ? status.compiler : "Unavailable",
          fix: status.compilerAvailable
            ? null
            : "Install GnuCOBOL and make cobc available on PATH.",
        },
      ]
    : [];
  return (
    <section aria-labelledby="setup">
      <div className="flex items-center justify-between border-b border-rule pb-2">
        <h2 id="setup" className="text-lg font-semibold">
          Setup
        </h2>
        <button
          type="button"
          disabled={!status && !failed}
          onClick={() => retry((x) => x + 1)}
          className="flex items-center gap-1.5 px-1 py-1 text-sm text-accent hover:underline disabled:text-ink-3"
        >
          <RefreshCw size={14} />
          Check again
        </button>
      </div>
      <div aria-live="polite">
        {failed ? (
          <p className="py-3 text-warn">Could not reach the server. Start it and check again.</p>
        ) : !status ? (
          <p className="py-3 text-ink-2">Checking setup…</p>
        ) : (
          <ul className="divide-y divide-rule">
            {rows.map(({ name, icon: Icon, value, fix }) => (
              <li key={name} className="py-2.5">
                <div className="flex items-center gap-2">
                  <Icon size={16} className="text-ink-3" />
                  {name}
                  <span
                    className={`ml-auto flex items-center gap-1.5 text-right text-xs ${fix ? "text-warn" : "text-ok"}`}
                  >
                    {fix ? <CircleAlert size={14} /> : <CheckCircle2 size={14} />}
                    {value}
                  </span>
                </div>
                {fix && <p className="ml-6 mt-1 text-xs text-ink-2">{fix}</p>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

export function Welcome() {
  const { theme, update } = useDisplayPrefs();
  const [recent, setRecent] = useState<Recent[] | null>(null);
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    let active = true;
    const refresh = () =>
      void api
        .projects()
        .then((ids) => {
          if (active) {
            setRecent(readRecent().filter((p) => ids.includes(p.id)));
            setOffline(false);
          }
        })
        .catch(() => {
          if (active) setOffline(true);
        });
    refresh();
    window.addEventListener("pageshow", refresh);
    return () => {
      active = false;
      window.removeEventListener("pageshow", refresh);
    };
  }, []);
  return (
    <div className="min-h-full bg-paper text-ink">
      <header className="flex h-12 items-center justify-between border-b border-rule bg-sunken px-4 md:px-7">
        <span className="flex items-center gap-2 font-semibold">
          <BrandMark />
          CobaltAssist
        </span>
        <button
          className="flex items-center gap-2 px-1 py-2 text-ink-2 hover:text-accent"
          onClick={() => update({ theme: theme === "dark" ? "light" : "dark" })}
        >
          {theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}
          {theme === "dark" ? "Light" : "Dark"} theme
        </button>
      </header>
      <main className="mx-auto max-w-5xl px-5 py-8 sm:px-10 md:py-12">
        <h1 className="mb-8 flex items-center gap-3 text-3xl font-semibold tracking-tight sm:text-4xl">
          <BrandMark className="size-10" />
          Welcome to CobaltAssist
        </h1>
        <div className="grid gap-9 md:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] md:gap-16">
          <div className="min-w-0 space-y-8">
            <section aria-labelledby="start">
              <h2 id="start" className="border-b border-rule pb-2 text-lg font-semibold">
                Start
              </h2>
              {samples.map(({ id, name, icon: Icon, detail }) => (
                <a
                  key={id}
                  href={projectLink(id)}
                  className="group flex items-center gap-3 border-b border-rule py-3 hover:bg-accent-tint"
                >
                  <Icon size={21} className="ml-1 shrink-0 text-accent" />
                  <div>
                    <div className="text-base font-semibold text-accent">{name}</div>
                    <div className="text-sm text-ink-2">{detail}</div>
                  </div>
                  <ArrowUpRight
                    size={16}
                    className="ml-auto mr-1 text-ink-3 group-hover:text-accent"
                  />
                </a>
              ))}
              <p className="mt-4 text-sm text-ink-2">
                Import your own COBOL. It is compiled and run only in Docker. Leave out secrets and
                build files.
              </p>
              <ProjectImports onImported={(id) => location.assign(projectLink(id))} />
            </section>
            <section aria-labelledby="recent">
              <h2 id="recent" className="border-b border-rule pb-2 text-lg font-semibold">
                Recent
              </h2>
              {offline ? (
                <p className="py-3 text-ink-2">
                  Could not load projects. Check the server and reload.
                </p>
              ) : recent?.length ? (
                <ul>
                  {recent.map(({ id, name }) => (
                    <li key={id}>
                      <a
                        href={projectLink(id)}
                        className="flex items-center gap-2 py-2 text-accent hover:underline"
                      >
                        <FolderOpen size={16} className="shrink-0" />
                        <span className="truncate">{name}</span>
                        <span className="ml-auto text-xs text-ink-3">
                          {samples.some((s) => s.id === id) ? "Sample" : id.slice(0, 8)}
                        </span>
                      </a>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="py-3 text-ink-3">
                  {recent
                    ? "Projects you open on this device will appear here."
                    : "Loading projects…"}
                </p>
              )}
            </section>
          </div>
          <div className="min-w-0 space-y-8">
            <section aria-labelledby="guides">
              <h2 id="guides" className="border-b border-rule pb-2 text-lg font-semibold">
                Get started
              </h2>
              <ol>
                {guides.map(({ title, href, detail, image }, i) => (
                  <li key={title}>
                    <a
                      href={href}
                      className="flex items-center gap-3 border-b border-rule py-3 hover:bg-accent-tint"
                    >
                      <img
                        src={image[theme]}
                        alt=""
                        className="aspect-video w-24 shrink-0 border border-rule object-cover sm:w-32"
                      />
                      <div>
                        <div className="font-semibold text-accent">
                          {i + 1}. {title}
                        </div>
                        <p className="mt-0.5 text-sm text-ink-2">{detail}</p>
                      </div>
                    </a>
                  </li>
                ))}
              </ol>
            </section>
            <Setup />
          </div>
        </div>
      </main>
    </div>
  );
}
