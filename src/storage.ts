// Storage can throw even on reads (private mode or disabled site storage).
export function sessionValue(
  key: string,
  storage?: Pick<Storage, "getItem">,
): string {
  try {
    return (storage || sessionStorage).getItem(key) || "";
  } catch {
    return "";
  }
}
export function saveSessionValue(
  key: string,
  value: string,
  storage?: Pick<Storage, "setItem">,
): boolean {
  try {
    (storage || sessionStorage).setItem(key, value);
    return true;
  } catch {
    return false;
  }
}
