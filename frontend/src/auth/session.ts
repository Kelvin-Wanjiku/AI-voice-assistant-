// Being logged in. After logging in, the backend gives this device a key; every request sends it,
// so Milo knows whose memories, plans and settings to use.
//
// "Stay logged in": the key is kept in this browser (localStorage) for up to 90 days.
// Otherwise it's kept only until the browser closes (sessionStorage), and lasts at most 12 hours.

const KEY = "milo.login";

// Where the backend is. Empty = the same address as the app (the laptop, or the Vite dev server's proxy).
// For the phone app or a separate online backend, set VITE_API_URL when building, e.g. https://api.example.com
export const API_BASE: string = (import.meta.env.VITE_API_URL ?? "").replace(/\/$/, "");

export interface Login {
  token: string;
  username: string;
  name: string;
}

function read(storage: Storage): Login | null {
  try {
    const raw = storage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Login) : null;
  } catch {
    return null;
  }
}

// Each tab keeps the login it started with, even if someone else logs in on another tab of the same browser.
// (This tab's own login, sessionStorage, comes before the one remembered for the browser, localStorage.)
let memoryLogin: Login | null = null;
let loaded = false;

export function currentLogin(): Login | null {
  if (!loaded) {
    loaded = true;
    try {
      memoryLogin = read(sessionStorage) ?? read(localStorage);
    } catch {
      memoryLogin = null;
    }
  }
  return memoryLogin;
}

export function saveLogin(login: Login, stayLoggedIn: boolean): void {
  clearLogin();
  try {
    (stayLoggedIn ? localStorage : sessionStorage).setItem(KEY, JSON.stringify(login));
  } catch {
    // private window: the login lasts while this page is open
  }
  memoryLogin = login;
  loaded = true;
}

export function clearLogin(): void {
  memoryLogin = null;
  loaded = true;
  try {
    localStorage.removeItem(KEY);
    sessionStorage.removeItem(KEY);
  } catch {
    // nothing to clear
  }
}

/** fetch() for Milo's backend: adds the login key, and notices when the login has ended. */
export async function miloFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const login = currentLogin();
  const headers = new Headers(init.headers);
  if (login) headers.set("Authorization", `Bearer ${login.token}`);
  const res = await fetch(API_BASE + path, { ...init, headers });
  if (res.status === 401 && !path.startsWith("/api/auth/login") && !path.startsWith("/api/auth/signup")) {
    clearLogin();
    window.dispatchEvent(new Event("milo:logged-out"));
  }
  return res;
}
