/**
 * Fenced code block in chat answers: plain text first, then syntax-coloured by Monaco's own tokenizer
 * (COBOL and the built-in languages). Monaco escapes the source, so its HTML is safe to insert. Monaco is
 * imported lazily so this component also renders on the server in tests.
 */
import { Check, Copy } from "lucide-react";
import { useEffect, useState } from "react";
import { IconButton } from "../ui/IconButton";

const LANG: Record<string, string> = { cbl: "cobol", cob: "cobol", cpy: "cobol", cobol: "cobol" };

export function CodeBlock({ code, lang }: { code: string; lang: string }) {
  const [html, setHtml] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const language = LANG[lang.toLowerCase()] ?? (lang.toLowerCase() || "plaintext");

  useEffect(() => {
    let live = true;
    void import("../monaco/setup")
      .then(({ monaco }) => monaco.editor.colorize(code, language, { tabSize: 4 }))
      .then((h) => live && setHtml(h))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [code, language]);

  const copy = () => {
    void navigator.clipboard.writeText(code).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };

  return (
    <div className="relative max-w-full rounded-sm border border-rule bg-sunken">
      <div className="flex h-7 items-center justify-between border-b border-rule pr-1 pl-3">
        <span className="font-mono text-xs text-ink-3">
          {language === "plaintext" ? "text" : language}
        </span>
        <IconButton
          label={copied ? "Copied" : "Copy code"}
          icon={copied ? Check : Copy}
          size={24}
          onClick={copy}
        />
      </div>
      {html ? (
        <pre
          className="overflow-x-auto p-3 font-mono text-[13px] leading-5"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      ) : (
        <pre className="overflow-x-auto p-3 font-mono text-[13px] leading-5 text-ink">{code}</pre>
      )}
    </div>
  );
}
