/** Browser-only overrides. Site defaults remain part of the static build. */
export const ODDS_KEY_STORAGE_KEYS = ['linesnipe_odds_api_key', 'linesnipe_odds_api_key_2'] as const
/** AcesAPI tennis key. Stored on this browser only. There is no site default. */
export const ACES_KEY_STORAGE_KEY = 'linesnipe_aces_api_key'
/** Session flag set after the in-app admin password. Convenience guard, not authentication. */
export const ADMIN_UNLOCK_STORAGE_KEY = 'linesnipe_admin_unlocked'

export function isAdminUnlocked(): boolean {
  try {
    if (typeof window === 'undefined') return false
    return window.sessionStorage.getItem(ADMIN_UNLOCK_STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

type KeyStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
export type KeyOverrides = [string, string]
type ReadResult = { ok: true; keys: KeyOverrides } | { ok: false; keys: KeyOverrides }
export type SaveResult = { ok: true } | { ok: false; error: string }

function browserStorage(): KeyStorage | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage
  } catch {
    return undefined
  }
}

export function readKeyOverrides(storage: KeyStorage | undefined = browserStorage()): ReadResult {
  if (!storage) return { ok: false, keys: ['', ''] }
  try {
    return {
      ok: true,
      keys: ODDS_KEY_STORAGE_KEYS.map(key => storage.getItem(key)?.trim() || '') as KeyOverrides,
    }
  } catch {
    return { ok: false, keys: ['', ''] }
  }
}

/** Only writes overrides. Never fetches, edits site defaults, or clears odds caches. */
export function saveKeyOverrides(
  keys: KeyOverrides,
  storage: KeyStorage | undefined = browserStorage()
): SaveResult {
  if (!storage) return { ok: false, error: 'Browser storage is unavailable. Settings were not saved.' }
  let previous: (string | null)[]
  try {
    previous = ODDS_KEY_STORAGE_KEYS.map(key => storage.getItem(key))
  } catch {
    return { ok: false, error: 'Could not read browser settings. Nothing was changed.' }
  }

  const write = (key: string, value: string | null) => {
    if (value) storage.setItem(key, value)
    else storage.removeItem(key)
  }
  try {
    ODDS_KEY_STORAGE_KEYS.forEach((key, index) => write(key, keys[index].trim()))
    return { ok: true }
  } catch {
    try {
      ODDS_KEY_STORAGE_KEYS.forEach((key, index) => write(key, previous[index]))
      return { ok: false, error: 'Could not save settings. Previous settings were restored.' }
    } catch {
      return {
        ok: false,
        error: 'Could not save both settings or fully restore them. Check key sources before retrying.',
      }
    }
  }
}

export function readAcesApiKey(storage: KeyStorage | undefined = browserStorage()): { ok: boolean; key: string } {
  if (!storage) return { ok: false, key: '' }
  try {
    return { ok: true, key: storage.getItem(ACES_KEY_STORAGE_KEY)?.trim() || '' }
  } catch {
    return { ok: false, key: '' }
  }
}

/** Writes only the tennis key. Never calls AcesAPI and never changes the odds keys. */
export function saveAcesApiKey(key: string, storage: KeyStorage | undefined = browserStorage()): SaveResult {
  if (!storage) return { ok: false, error: 'Browser storage is unavailable. Settings were not saved.' }
  const trimmed = key.trim()
  let previous: string | null
  try {
    previous = storage.getItem(ACES_KEY_STORAGE_KEY)
  } catch {
    return { ok: false, error: 'Could not read browser settings. Nothing was changed.' }
  }
  const write = (value: string | null) => {
    if (value) storage.setItem(ACES_KEY_STORAGE_KEY, value)
    else storage.removeItem(ACES_KEY_STORAGE_KEY)
  }
  try {
    write(trimmed)
    return { ok: true }
  } catch {
    try {
      write(previous)
      return { ok: false, error: 'Could not save settings. Previous settings were restored.' }
    } catch {
      return { ok: false, error: 'Could not save the tennis key or fully restore it. Check key sources before retrying.' }
    }
  }
}
