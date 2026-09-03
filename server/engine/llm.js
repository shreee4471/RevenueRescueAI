// Optional LLM narrative layer (OpenAI-compatible). If no API key is set,
// the statistical investigator output is returned untouched.
const BASE_URL = process.env.RRAI_LLM_BASE_URL || 'https://api.openai.com/v1';
const MODEL = process.env.RRAI_LLM_MODEL || 'gpt-4o-mini';

export function llmConfigured() {
  return Boolean(process.env.RRAI_LLM_API_KEY);
}

export async function llmNarrative(investigation) {
  if (!llmConfigured()) return null;
  const prompt = `You are the AI investigator for Revenue Rescue AI, a payment-revenue recovery system.
Below are statistical findings mined from transaction data. Write a concise executive brief (max 220 words):
- Lead with the single highest-impact opportunity and its estimated dollar value.
- Group related patterns.
- End with 3 prioritized recommendations, each tied to a finding.
Use plain business language. No markdown headings, no bullet symbols — short paragraphs and numbered recommendations.

FINDINGS (JSON):
${JSON.stringify(investigation.findings.map(f => ({ title: f.title, severity: f.severity, evidence: f.evidence })), null, 1)}

OPEN STATS: ${JSON.stringify(investigation.openStats)}
MODEL AUC: ${investigation.modelMetrics ? investigation.modelMetrics.auc.toFixed(3) : 'n/a'}`;

  try {
    const res = await fetch(`${BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${process.env.RRAI_LLM_API_KEY}`
      },
      body: JSON.stringify({
        model: MODEL,
        messages: [{ role: 'user', content: prompt }],
        temperature: 0.4
      })
    });
    if (!res.ok) throw new Error(`LLM HTTP ${res.status}`);
    const data = await res.json();
    const text = data.choices?.[0]?.message?.content?.trim();
    return text || null;
  } catch (err) {
    return { error: `LLM enhancement failed: ${err.message}` };
  }
}
