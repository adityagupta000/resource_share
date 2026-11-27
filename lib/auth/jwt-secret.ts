export class JwtConfigurationError extends Error {
  constructor() {
    super(
      'JWT_SECRET must be set to a non-placeholder value of at least 32 UTF-8 bytes.'
    );
    this.name = 'JwtConfigurationError';
  }
}

const PLACEHOLDER_PATTERNS = [
  /change[-_ ]?me|change[-_ ]?in[-_ ]?production|change[-_ ]?for[-_ ]?production/i,
  /replace[-_ ]?(?:me|this)|placeholder|example|sample|demo|default|your[-_ ]|local[-_ ]?dev|test[-_ ]?secret/i,
];

function isRepeatedPattern(value: string): boolean {
  const maxPatternLength = Math.min(32, Math.floor(value.length / 2));
  for (let length = 1; length <= maxPatternLength; length += 1) {
    if (value.length % length !== 0) {
      continue;
    }

    const pattern = value.slice(0, length);
    if (pattern.repeat(value.length / length) === value) {
      return true;
    }
  }

  return false;
}

export function getJwtSecret(): Uint8Array {
  const configuredSecret = process.env.JWT_SECRET;
  const encodedSecret = configuredSecret
    ? new TextEncoder().encode(configuredSecret)
    : null;

  if (
    !configuredSecret ||
    configuredSecret.trim().length === 0 ||
    !encodedSecret ||
    encodedSecret.byteLength < 32 ||
    PLACEHOLDER_PATTERNS.some((pattern) => pattern.test(configuredSecret)) ||
    new Set(encodedSecret).size < 16 ||
    isRepeatedPattern(configuredSecret)
  ) {
    throw new JwtConfigurationError();
  }

  return encodedSecret;
}
