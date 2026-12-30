const key = "wgms:celebrate-login";

export function queueLoginCelebration(callbackUrl: string) {
  try {
    const path = new URL(callbackUrl, location.origin).pathname;
    if (path === "/" || path === "/dashboard") {
      sessionStorage.setItem(key, String(Date.now() + 30_000));
    } else {
      sessionStorage.removeItem(key);
    }
  } catch {
    // Storage may be blocked. Never interrupt sign-in for a visual effect.
  }
}

export function takeLoginCelebration() {
  try {
    const expires = Number(sessionStorage.getItem(key));
    sessionStorage.removeItem(key);
    return expires > Date.now();
  } catch {
    return false;
  }
}
