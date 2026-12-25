export type LogLevel = "info" | "warn" | "error";

interface LogPayload {
  level: LogLevel;
  event: string;
  message?: string;
  context?: Record<string, unknown>;
  timestamp: string;
}

async function emit(payload: LogPayload): Promise<void> {
  const line = JSON.stringify(payload);
  if (payload.level === "error") console.error(line);
  else if (payload.level === "warn") console.warn(line);
  else console.log(line);

  const webhook = process.env.ERROR_WEBHOOK_URL?.trim();
  if (payload.level === "error" && webhook) {
    try {
      await fetch(webhook, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: line,
      });
    } catch {
      // Never throw from logger
    }
  }
}

export function logInfo(event: string, context?: Record<string, unknown>, message?: string): void {
  void emit({ level: "info", event, message, context, timestamp: new Date().toISOString() });
}

export function logWarn(event: string, context?: Record<string, unknown>, message?: string): void {
  void emit({ level: "warn", event, message, context, timestamp: new Date().toISOString() });
}

export function logError(event: string, err: unknown, context?: Record<string, unknown>): void {
  const message = err instanceof Error ? err.message : String(err);
  void emit({ level: "error", event, message, context, timestamp: new Date().toISOString() });
}
