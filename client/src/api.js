async function req(path, options) {
  const res = await fetch(`/api${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...options
  });
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try { msg = (await res.json()).error || msg; } catch { /* ignore */ }
    throw new Error(msg);
  }
  return res.json();
}

export const api = {
  health: () => req('/health'),
  summary: () => req('/summary'),
  queue: (limit = 50) => req(`/queue?limit=${limit}`),
  cases: (params) => req(`/cases?${new URLSearchParams(params)}`),
  case: (id) => req(`/cases/${id}`),
  act: (id, action) => req(`/cases/${id}/actions`, { method: 'POST', body: JSON.stringify({ action }) }),
  batch: (limit) => req('/queue/batch', { method: 'POST', body: JSON.stringify({ limit }) }),
  investigate: (llm) => req(`/investigate${llm ? '?llm=1' : ''}`),
  settings: () => req('/settings')
};

export const money = (n, { compact = false } = {}) => {
  if (n == null) return '—';
  if (compact && Math.abs(n) >= 1000) {
    return `$${(n / 1000).toLocaleString('en-US', { maximumFractionDigits: 1 })}k`;
  }
  return `$${Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

export const pct = (n) => `${(n * 100).toFixed(1)}%`;

export const timeAgo = (hours) => {
  if (hours == null) return '—';
  if (hours < 1) return 'just now';
  if (hours < 24) return `${Math.round(hours)}h ago`;
  return `${Math.round(hours / 24)}d ago`;
};

export const ACTION_LABELS = {
  retry_now: 'Retry now',
  send_reminder: 'Send reminder',
  alt_method_prompt: 'Prompt alt method',
  delay_retry: 'Delay retry',
  dunning_escalate: 'Escalate dunning',
  no_action: 'No action'
};

export const CODE_LABELS = {
  insufficient_funds: 'Insufficient funds',
  card_expired: 'Card expired',
  auth_declined: 'Auth declined',
  gateway_timeout: 'Gateway timeout',
  three_ds_failed: '3-DS failed',
  fraud_block: 'Fraud block',
  no_method_on_file: 'No method on file',
  checkout_abandonment: 'Checkout abandonment',
  unknown: 'Unknown'
};

export const TYPE_LABELS = {
  subscription_renewal: 'Subscription',
  one_time: 'One-time',
  installment: 'Installment',
  checkout: 'Checkout'
};
