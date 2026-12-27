// Copy HTTP log payloads while masking credential fields and inline env
// bindings. Cap recursion so a cycle cannot pin the logger.

const SENSITIVE_KEYS = new Set<string>([
  "password",
  "currentpassword",
  "newpassword",
  "passwordconfirmation",
  "password_confirmation",
  "passwordconfirm",
  "password_confirm",
  "confirmpassword",
  "confirm_password",
  "secret",
  "claimsecret",
  "secretvalues",
  "leasetoken",
  "client_secret",
  "clientsecret",
  "access_token",
  "accesstoken",
  "refresh_token",
  "refreshtoken",
  "id_token",
  "idtoken",
  "api_key",
  "apikey",
  "authorization",
  "auth_token",
  "authtoken",
  "session_token",
  "sessiontoken",
  "private_key",
  "privatekey",
  "bridgeauthtoken",
  "deviceprivatekeypem",
  "devicetoken",
  "kubeconfig",
  "sshprivatekey",
  "tokenid",
  "tokensecret",
  "x-openclaw-auth",
  "x-openclaw-token",
]);

const MAX_DEPTH = 6;
const REDACTED = "[REDACTED]";

function isPlainObject(value: object): boolean {
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function walk(value: unknown, depth: number, parentKey?: string): unknown {
  if (depth > MAX_DEPTH) return undefined;
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) {
    if (depth + 1 > MAX_DEPTH) return undefined;
    return value.map((entry) => walk(entry, depth + 1));
  }
  const out: Record<string, unknown> = {};
  const entries = value as Record<string, unknown>;
  const legacyEnvMap = (parentKey === "env" || parentKey === "envvars") && isPlainObject(entries);
  // Gateway adapters also accept a legacy token field in their config.
  const gatewayConfig = parentKey === "adapterconfig" || parentKey === "agentdefaultspayload";
  for (const [key, entry] of Object.entries(entries)) {
    const lowerKey = key.toLowerCase();
    const inlineValue = (entries.type === "plain" && key === "value") ||
      (legacyEnvMap && typeof entry === "string");
    if (
      SENSITIVE_KEYS.has(lowerKey) ||
      (gatewayConfig && lowerKey === "token") ||
      (inlineValue && depth < MAX_DEPTH)
    ) {
      out[key] = REDACTED;
      continue;
    }
    out[key] = walk(entry, depth + 1, lowerKey);
  }
  return out;
}

export function redactSensitive(value: unknown, depth = 0): unknown {
  return walk(value, depth);
}
