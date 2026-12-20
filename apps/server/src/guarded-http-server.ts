import { type IncomingMessage, Server } from "node:http";
import type { Duplex } from "node:stream";

/** Creating or joining a match needs far less than this. */
const MAX_BODY_BYTES = 4096;
const METHODS: readonly (string | undefined)[] = ["GET", "HEAD", "POST", "OPTIONS"];

/**
 * Drops requests that Colyseus cannot handle. It builds a URL from the request without catching
 * errors, so one malformed request would stop the process and every match in it. It also puts no
 * limit on the size of a request.
 */
export class GuardedHttpServer extends Server {
  override emit(event: string, ...args: unknown[]): boolean {
    if (event === "request" || event === "upgrade") {
      const request = args[0] as IncomingMessage;
      if (!isSafe(request)) {
        const socket = request.socket as Duplex;
        socket.end("HTTP/1.1 400 Bad Request\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
        return true;
      }
    }
    return super.emit(event, ...args);
  }
}

function isSafe({ method, url = "", headers }: IncomingMessage): boolean {
  const { host = "", "x-forwarded-proto": protocol = "http" } = headers;
  return (
    METHODS.includes(method) &&
    /^https?$/.test(String(protocol)) &&
    /^[\w.:[\]-]+$/.test(host) &&
    url.startsWith("/") &&
    URL.canParse(`http://${host}${url}`) &&
    headers["transfer-encoding"] === undefined &&
    Number(headers["content-length"] ?? 0) <= MAX_BODY_BYTES
  );
}
