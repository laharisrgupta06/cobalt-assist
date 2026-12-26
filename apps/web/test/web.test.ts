/**
 * Web client logic against the real Express app (fake LLM provider, no network): the POST-SSE reader,
 * citation chips, symbol resolution with decoded tables, and the COBOL line tokenizer.
 */
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp, createServices, type ExplainResult } from "@cobalt/server";
import { FakeProvider } from "../../server/test/fake-provider.js";
import { testEnv } from "../../server/test/helpers.js";
import { api, explainStream, postSse } from "../src/api/client";
import { Markdown, type Citation } from "../src/components/Markdown";
import { tokenizeLine } from "../src/monaco/cobol-language";
import { SymbolIndex, symbolMarkdown } from "../src/symbols";

const ANSWER =
  "- Monthly TDS is the annual tax plus cess divided by 12 in 4000-COMPUTE-CESS-TDS [[src/TAXCALC.cbl:62-65]].\n" +
  "- It also reads WS-MAGIC-RATE [[src/OTHER.cbl:3-4]].";

let server: Server;
let base = "";
const realFetch = globalThis.fetch;

beforeAll(async () => {
  const services = createServices(testEnv().cfg, {
    provider: new FakeProvider([{ text: ANSWER }]),
    workspaceId: "web-test",
  });
  server = createApp(services).listen(0, "127.0.0.1");
  await new Promise<void>((r) => server.once("listening", () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  // The browser calls same-origin "/api/…" through the Vite proxy; point those at the test server.
  vi.stubGlobal("fetch", (input: string, init?: RequestInit) =>
    realFetch(input.startsWith("/") ? `${base}${input}` : input, init),
  );
});

afterAll(() => {
  vi.unstubAllGlobals();
  server.close();
});

describe("api client", () => {
  it("reads repo, files and graph from the live routes", async () => {
    const repo = await api.repo();
    expect(repo.programs.map((p) => p.id).sort()).toEqual([
      "FORM16",
      "PAYROLL",
      "PAYRPT",
      "TAXCALC",
    ]);
    expect(
      (await api.files()).some((f) => f.path === "copybooks/TAXSLAB.cpy" && f.kind === "copybook"),
    ).toBe(true);
    const g = await api.graph();
    expect(g.nodes.every((n) => ["program", "copybook", "dataset"].includes(n.kind))).toBe(true);
  });

  it("surfaces server errors with their message", async () => {
    await expect(api.symbol("data:NOPE::X")).rejects.toThrow("unknown symbol data:NOPE::X");
  });

  it("finds the FORM16 hazard from a TAXSLAB seed", async () => {
    const r = await api.impact({ seeds: ["copybook:TAXSLAB"] });
    expect(r.affected.program?.map((p) => p.label).sort()).toEqual([
      "FORM16",
      "PAYROLL",
      "PAYRPT",
      "TAXCALC",
    ]);
    expect(
      r.hazards.some(
        (h) => h.kind === "HARDCODED_TABLE_BOUND" && h.origin.file === "src/FORM16.cbl",
      ),
    ).toBe(true);
  });
});

describe("explain over POST SSE", () => {
  it("streams deltas and a verified result whose citations drive the chips", async () => {
    const events: string[] = [];
    let text = "";
    let done: ExplainResult | undefined;
    await explainStream(
      { question: "How is monthly TDS computed?" },
      {
        onEvent: (event, data) => {
          events.push(event);
          if (event === "delta") text += (data as { text: string }).text;
          if (event === "done") done = data as ExplainResult;
        },
      },
    );
    expect(events.at(-1)).toBe("done");
    expect(text).toBe(ANSWER);
    expect(done?.meta.provider).toBe("fake");
    expect(done?.verification.verified).toBe(false);
    expect(done?.verification.unknownIdentifiers).toEqual(["WS-MAGIC-RATE"]);

    const status = (c: Citation) => {
      const hit = done?.verification.citations.find(
        (v) => v.file === c.file && v.start === c.start && v.end === c.end,
      );
      return hit?.valid
        ? { status: "verified" as const }
        : { status: "unverified" as const, reason: hit?.reason ?? "" };
    };
    const html = renderToStaticMarkup(
      createElement(Markdown, { text, citeStatus: status, onCite: () => {} }),
    );
    expect(html).toMatch(
      /data-status="verified"[^>]*aria-label="Citation TAXCALC\.cbl:62-65, confirmed/,
    );
    expect(html).toMatch(
      /data-status="unverified"[^>]*aria-label="Citation OTHER\.cbl:3-4, not confirmed/,
    );
    expect(html).toContain("file not in the provided context");
  });

  it("reassembles events split across network chunks", async () => {
    const enc = new TextEncoder();
    const parts = [
      'event: delta\ndata: {"te',
      'xt":"a"}\n\nevent: del',
      'ta\ndata: {"text":"b"}\n\n',
      'event: done\ndata: {"ok":true}',
    ];
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        for (const p of parts) c.enqueue(enc.encode(p));
        c.close();
      },
    });
    vi.stubGlobal("fetch", async () => new Response(body, { status: 200 }));
    const seen: [string, unknown][] = [];
    await postSse("/explain", {}, { onEvent: (e, d) => seen.push([e, d]) });
    expect(seen).toEqual([
      ["delta", { text: "a" }],
      ["delta", { text: "b" }],
      ["done", { ok: true }],
    ]);
    vi.stubGlobal("fetch", (input: string, init?: RequestInit) =>
      realFetch(input.startsWith("/") ? `${base}${input}` : input, init),
    );
  });
});

describe("markdown", () => {
  it("renders model text as text, never as HTML", () => {
    const html = renderToStaticMarkup(
      createElement(Markdown, {
        text: "<img src=x onerror=alert(1)> **bold**",
        citeStatus: () => ({ status: "pending" as const }),
        onCite: () => {},
      }),
    );
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img");
    expect(html).toContain("<strong>bold</strong>");
  });

  it("renders italics and keeps the numbers of separated steps", () => {
    const html = renderToStaticMarkup(
      createElement(Markdown, {
        text: "1. One\n\n*Evidence:* A * B * C\n\n2. Two",
        citeStatus: () => ({ status: "pending" as const }),
        onCite: () => {},
      }),
    );
    expect(html).toContain("<em>Evidence:</em> A * B * C");
    expect(html).toContain('<ol start="2"');
  });

  it("renders tables with citations in cells, and horizontal rules", () => {
    const html = renderToStaticMarkup(
      createElement(Markdown, {
        text: "Intro\n\n| Step | Source |\n|------|:---:|\n| Open | [[src/A.cbl:3-4]] |\n\n---\nAfter",
        citeStatus: () => ({ status: "verified" as const }),
        onCite: () => {},
      }),
    );
    expect(html).toContain("<th");
    expect(html).toMatch(/<td[^>]*>Open<\/td>/);
    expect(html).toContain("A.cbl:3-4");
    expect(html).not.toContain("|---");
    expect(html).toContain("<hr");
    expect(html).toContain("<p>After</p>");
  });
});

describe("symbol index", () => {
  it("resolves a word from the file's own program and attaches the decoded slab table", async () => {
    const idx = new SymbolIndex(await api.graph("all"), await api.repo());
    const node = idx.resolve("slab-rate", "src/TAXCALC.cbl");
    expect(node?.id).toBe("data:TAXCALC::TAX-SLAB-TABLE.TAX-SLAB.SLAB-RATE");
    expect(idx.resolve("SLAB-RATE", "src/FORM16.cbl")?.program).toBe("FORM16");
    expect(idx.resolve("NO-SUCH-FIELD", "src/TAXCALC.cbl")).toBeUndefined();
    const info = await idx.load(node?.id ?? "");
    expect(info?.item?.pic).toBe("V9(4)");
    expect(info?.table?.rows).toHaveLength(7);
    expect(info?.table?.rows[6]).toEqual({ "SLAB-LOWER": "2400000.00", "SLAB-RATE": "0.3000" });
    const md = symbolMarkdown(info!);
    expect(md).toContain("Decoded table TAX-SLAB");
    expect(md).toContain("2100-TAX-ONE-SLAB");
  });
});

describe("COBOL tokenizer", () => {
  const scopes = (line: string) => tokenizeLine(line).map((t) => [t.startIndex, t.scopes]);

  it("treats column 7 '*' as a comment and columns 73+ as identification", () => {
    expect(scopes("      * A COMMENT")).toEqual([
      [0, "sequence"],
      [6, "comment"],
    ]);
    const long = `       MOVE A TO B.${" ".repeat(53)}SEQ00010`;
    expect(tokenizeLine(long).at(-1)).toEqual({ startIndex: 72, scopes: "comment.ident" });
  });

  it("marks level numbers, keywords, PIC strings and literals", () => {
    const line = "           05  WS-UPPER            PIC 9(9)V99 VALUE 0.";
    const toks = tokenizeLine(line);
    const at = (s: string) => toks.find((t) => t.startIndex === line.indexOf(s))?.scopes;
    expect(at("05")).toBe("number.level");
    expect(at("WS-UPPER")).toBe("identifier");
    expect(at("PIC")).toBe("keyword");
    expect(at("9(9)V99")).toBe("type.pic");
    expect(at("VALUE")).toBe("keyword");
    expect(tokenizeLine('           DISPLAY "HELLO" ZERO').map((t) => t.scopes)).toEqual([
      "sequence",
      "",
      "keyword",
      "",
      "string",
      "",
      "constant",
    ]);
  });
});
