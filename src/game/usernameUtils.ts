export const USERNAME_MIN_LENGTH = 2;
export const USERNAME_MAX_LENGTH = 24;
export const USERNAME_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9 _-]{0,22}[A-Za-z0-9])$/;
export const USERNAME_KEY_PATTERN = /^[a-z0-9](?:[a-z0-9_-]{0,22}[a-z0-9])$/;

export function collapseUsername(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ');
}

export function normalizeUsernameKey(raw: string): string {
  return collapseUsername(raw)
    .toLowerCase()
    .replace(/\s+/g, '_');
}

export function validateUsername(
  raw: string,
): { ok: true; username: string; key: string } | { ok: false; error: string } {
  const cleaned = collapseUsername(raw);
  if (cleaned.length < USERNAME_MIN_LENGTH) {
    return {
      ok: false,
      error: `Username must be at least ${USERNAME_MIN_LENGTH} characters.`,
    };
  }
  if (cleaned.length > USERNAME_MAX_LENGTH) {
    return {
      ok: false,
      error: `Username must be ${USERNAME_MAX_LENGTH} characters or fewer.`,
    };
  }
  if (!USERNAME_PATTERN.test(cleaned)) {
    return {
      ok: false,
      error: 'Use only letters, numbers, spaces, hyphens (-), or underscores (_), starting and ending with a letter or number.',
    };
  }
  const key = normalizeUsernameKey(cleaned);
  if (!USERNAME_KEY_PATTERN.test(key)) {
    return {
      ok: false,
      error: 'Username contains unsupported characters.',
    };
  }
  return { ok: true, username: cleaned, key };
}

export function sanitizeNickname(raw: string): string {
  const stripped = collapseUsername(raw)
    .replace(/[^A-Za-z0-9 _-]/g, '')
    .slice(0, USERNAME_MAX_LENGTH)
    .replace(/^[\s_-]+|[\s_-]+$/g, '')
    .trim();
  if (stripped.length >= USERNAME_MIN_LENGTH && USERNAME_PATTERN.test(stripped) && USERNAME_KEY_PATTERN.test(normalizeUsernameKey(stripped))) {
    return stripped;
  }
  return 'Commander';
}
