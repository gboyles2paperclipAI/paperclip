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

  const containsRawValue = (input: string) => {
    for (const value of rawValues) {
      if (input.includes(value)) return true;
    }
    return false;
  };

  const jsonStringTokenPattern = /"(?:\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4})|[^"\\])*"/g;

  function decodedContainsRawValue(input: string): boolean {
    if (!input.includes("\\")) return false;

    const seen = new Set<string>();
    const inspect = (value: unknown, depth: number): boolean => {
      if (depth > 2) return false;
      if (typeof value === "string") {
        if (containsRawValue(value)) return true;
        if (!value.includes("\\")) return false;
        return inspectJson(value, depth + 1);
      }
      if (Array.isArray(value)) return value.some((child) => inspect(child, depth + 1));
      if (value !== null && typeof value === "object") {
        return Object.values(value).some((child) => inspect(child, depth + 1));
      }
      return false;
    };

    const inspectJson = (candidate: string, depth: number): boolean => {
      const key = `${depth}:${candidate}`;
      if (seen.has(key)) return false;
      seen.add(key);

      try {
        return inspect(JSON.parse(candidate) as unknown, depth);
      } catch {
        for (const token of candidate.matchAll(jsonStringTokenPattern)) {
          try {
            if (inspect(JSON.parse(token[0]) as unknown, depth)) return true;
          } catch {
            // Ignore malformed tokens and continue checking the remaining line.
          }
        }
        return false;
      }
    };

    return inspectJson(input, 0);
  }

  const text = (input: string) => {
    if (!pattern) return input;
    // A decoded match means the entire line or field is unsafe. Keep the
    // original shape out of the sink instead of re-serializing it.
    if (decodedContainsRawValue(input)) return REDACTED_EVENT_VALUE;
    return input.replace(pattern, REDACTED_EVENT_VALUE);
  };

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
        const lines = input.split("\n");
        pending = lines.pop() ?? "";
        return lines.map((line) => `${text(line)}\n`).join("");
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
