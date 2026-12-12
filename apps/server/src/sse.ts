/** Minimal Server-Sent Events helper. */
import type { Response } from "express";

export interface Sse {
  send(event: string, data: unknown): void;
  end(): void;
}

export function openSse(res: Response): Sse {
  res.status(200);
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders();
  return {
    send(event, data) {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    },
    end() {
      res.end();
    },
  };
}
