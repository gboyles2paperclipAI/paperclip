import { REDACTED_EVENT_VALUE } from "../redaction.js";

type JsonKeySchema = Readonly<Record<string, unknown>>;

export function createHeartbeatSecretMask(values: Iterable<string>) {
  const rawValues = new Set<string>();
  const literals = new Set<string>();
  for (const value of values) {
    if (!value) continue;
    rawValues.add(value);
    literals.add(value);
    // Some adapters stream JSON lines containing escaped environment values.
    literals.add(JSON.stringify(value).slice(1, -1));
  }
  const ordered = [...literals].sort((left, right) => right.length - left.length);
  const pattern = ordered.length > 0
    ? new RegExp(ordered.map((value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "g")
    : null;

  const text = (input: string) => pattern ? input.replace(pattern, REDACTED_EVENT_VALUE) : input;

  function jsonValue(value: unknown, schema?: unknown): unknown {
    if (typeof value === "string") return text(value);
    if (value === null || typeof value === "number" || typeof value === "boolean") {
      return rawValues.has(JSON.stringify(value)) ? REDACTED_EVENT_VALUE : value;
    }
    if (Array.isArray(value)) return value.map((child) => jsonValue(child));
    if (typeof value === "object") {
      const prototype = Object.getPrototypeOf(value);
      if (prototype === Object.prototype || prototype === null) {
        const reserved = schema && typeof schema === "object" ? schema as JsonKeySchema : undefined;
        const entries = Object.entries(value).map(([key, child]) => {
          const declared = reserved !== undefined && Object.hasOwn(reserved, key);
          return {
            key,
            maskedKey: declared ? key : text(key),
            child,
            childSchema: declared ? reserved[key] : undefined,
          };
        });
        // Keep existing names in place and give colliding masked names a unique suffix.
        const usedKeys = new Set(entries.filter(({ key, maskedKey }) => key === maskedKey).map(({ key }) => key));
        return Object.fromEntries(entries.map(({ key, maskedKey, child, childSchema }) => {
          let name = maskedKey;
          if (name !== key) {
            for (let suffix = 2; usedKeys.has(name); suffix++) name = `${maskedKey}#${suffix}`;
            usedKeys.add(name);
          }
          return [name, jsonValue(child, childSchema)];
        }));
      }
    }
    return value;
  }

  function record(
    input: Record<string, unknown> | null,
    keySchema?: JsonKeySchema,
  ): Record<string, unknown> | null {
    if (!pattern || input === null) return input;
    return jsonValue(input, keySchema) as Record<string, unknown>;
  }

  function stream() {
    let pending = "";
    return {
      push(chunk: string): string {
        if (!pattern) return chunk;
        const input = pending + chunk;
        // Hold only the trailing text that could complete a match in the next chunk.
        let cutoff = input.length;
        for (const value of ordered) {
          const first = value.charAt(0);
          const earliest = Math.max(0, input.length - value.length + 1);
          for (let start = input.indexOf(first, earliest); start >= 0 && start < cutoff;
            start = input.indexOf(first, start + 1)) {
            if (value.startsWith(input.slice(start))) {
              cutoff = start;
              break;
            }
          }
        }

        let emitted = "";
        let cursor = 0;
        for (const match of input.matchAll(pattern)) {
          if (match.index >= cutoff) break;
          emitted += input.slice(cursor, match.index) + REDACTED_EVENT_VALUE;
          cursor = match.index + match[0].length;
        }
        cutoff = Math.max(cursor, cutoff);
        pending = input.slice(cutoff);
        return emitted + input.slice(cursor, cutoff);
      },
      drain(): string {
        const output = text(pending);
        pending = "";
        return output;
      },
    };
  }

  return { text, record, stream };
}
