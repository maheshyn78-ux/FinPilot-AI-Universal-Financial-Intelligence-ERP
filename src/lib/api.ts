let authToken: string | null = null;

export function setAuthToken(token: string | null) {
  authToken = token;
}

export function getAuthToken(): string | null {
  return authToken;
}

export async function apiRequest<T = any>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (authToken) {
    headers.set('Authorization', `Bearer ${authToken}`);
  }
  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, { ...options, headers });
  const contentType = res.headers.get('content-type') || '';

  if (!res.ok) {
    if (contentType.includes('application/json')) {
      const err = await res.json();
      throw new Error(err.error || `Request failed (${res.status})`);
    }
    throw new Error(`Request failed (${res.status})`);
  }

  if (contentType.includes('application/json')) {
    return res.json() as Promise<T>;
  }
  return res.text() as unknown as Promise<T>;
}

export async function downloadReportFile(
  orgId: string,
  params: {
    format: 'pdf' | 'xlsx' | 'csv' | 'json' | 'tally_xml' | 'zip';
    reportType: string;
    startDate?: string;
    endDate?: string;
  }
): Promise<void> {
  const q = new URLSearchParams({
    format: params.format,
    reportType: params.reportType,
  });
  if (params.startDate) q.set('startDate', params.startDate);
  if (params.endDate) q.set('endDate', params.endDate);

  const headers: Record<string, string> = {};
  if (authToken) headers['Authorization'] = `Bearer ${authToken}`;

  const res = await fetch(`/api/workspaces/${orgId}/reports/download?${q.toString()}`, {
    headers,
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || 'Failed to download report');
  }

  const blob = await res.blob();
  const extMap: Record<string, string> = {
    pdf: 'pdf',
    xlsx: 'xlsx',
    csv: 'csv',
    json: 'json',
    tally_xml: 'xml',
    zip: 'zip',
  };
  const filename = `FinPilot_${params.reportType}.${extMap[params.format] || params.format}`;
  const blobUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(blobUrl);
}
