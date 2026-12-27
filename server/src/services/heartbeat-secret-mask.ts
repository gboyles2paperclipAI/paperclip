import { REDACTED_EVENT_VALUE } from "../redaction.js";

type JsonKeySchema = Readonly<Record<string, unknown>>;

const MAX_DECODED_JSON_DEPTH = 2;
const MAX_DECODED_JSON_BYTES = 64 * 1024;
const JSON_VALUE_TOKEN = /"(?:[^"\\]|\\.)*"|[{}\[\]]|-?\d[\d.eE+-]*|true|false|null/g;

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

  function shouldMaskDecodedJson(input: string, depth = 0): boolean {
    if (!input.includes("\\")) return false;
    if (depth > MAX_DECODED_JSON_DEPTH || Buffer.byteLength(input) > MAX_DECODED_JSON_BYTES) return true;

    try {
      JSON.parse(input);
      // Inspect the original tokens so duplicate keys cannot hide earlier values.
      for (const [token] of input.matchAll(JSON_VALUE_TOKEN)) {
        if (token === "}" || token === "]") {
          depth--;
          continue;
        }
        if (depth > MAX_DECODED_JSON_DEPTH) return true;
        if (token === "{" || token === "[") depth++;
        if (token.startsWith('"')) {
          const decoded = JSON.parse(token) as string;
          if (containsRawValue(decoded) || shouldMaskDecodedJson(decoded, depth + 1)) return true;
        }
      }
    } catch {
      return true;
    }
    return false;
  }

  const text = (input: string) => {
    if (!pattern) return input;
    // A decoded match or incomplete inspection makes the entire field unsafe.
    if (shouldMaskDecodedJson(input)) return REDACTED_EVENT_VALUE;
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
