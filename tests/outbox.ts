import { existsSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";

// Where the local send_email binding writes message bodies.
const OUTBOX = join(process.cwd(), ".cloudflare/tmp/email");

function textFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? textFiles(path) : path.endsWith(".txt") ? [path] : [];
  });
}

export function clearOutbox() {
  rmSync(OUTBOX, { recursive: true, force: true });
}

/** Bodies of every email "sent" since the last clearOutbox(). */
export function sentEmails(): string[] {
  return textFiles(OUTBOX).map((file) => readFileSync(file, "utf8"));
}
