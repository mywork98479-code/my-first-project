export function getApiToken(): string {
  const w = window as unknown as { sathiAuth?: { token?: string } };
  return w.sathiAuth?.token || '';
}

export function apiFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  const token = getApiToken();
  if (token) {
    headers.set('x-sathi-token', token);
  }
  return fetch(input, { ...init, headers });
}
