import {
  FINDING_CATEGORIES,
  GEMINI_MODELS,
  MAX_DOC_CHARS_FOR_ANALYSIS,
  MAX_DOC_CHARS_FOR_SELECTION,
  MAX_SKILLS_FOR_SELECTION,
  MAX_SKILL_DESCRIPTION_CHARS
} from './constants.js';

function extractJsonCandidateBlocks(rawText) {
  const text = String(rawText || '').trim();
  if (!text) return [];

  const candidates = [];
  const fenceRegex = /```(?:json)?\s*([\s\S]*?)```/gi;
  let fenceMatch = null;
  while ((fenceMatch = fenceRegex.exec(text)) !== null) {
    if (fenceMatch[1]?.trim()) {
      candidates.push(fenceMatch[1].trim());
    }
  }

  candidates.push(text);

  const firstObj = text.indexOf('{');
  const lastObj = text.lastIndexOf('}');
  if (firstObj >= 0 && lastObj > firstObj) {
    candidates.push(text.slice(firstObj, lastObj + 1).trim());
  }

  const firstArr = text.indexOf('[');
  const lastArr = text.lastIndexOf(']');
  if (firstArr >= 0 && lastArr > firstArr) {
    candidates.push(text.slice(firstArr, lastArr + 1).trim());
  }

  return candidates;
}

export function parseModelJsonObject(rawText) {
  const candidates = extractJsonCandidateBlocks(rawText);
  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate);
    } catch {
      // Try next candidate.
    }
  }
  throw new Error('Could not parse JSON from model response');
}

function normalizeFinding(rawFinding) {
  const finding = rawFinding && typeof rawFinding === 'object' ? rawFinding : {};
  const category = String(finding.category || '').toLowerCase();
  return {
    category: FINDING_CATEGORIES.includes(category) ? category : 'medium',
    title: String(finding.title || 'Untitled issue').trim(),
    section: String(finding.section || '').trim(),
    issue: String(finding.issue || '').trim(),
    suggestion: String(finding.suggestion || '').trim(),
    reasoning: String(finding.reasoning || '').trim()
  };
}

export function parseAnalysisPayload(rawText) {
  const parsed = parseModelJsonObject(rawText);
  const payload = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};

  const findings = Array.isArray(payload.findings) ? payload.findings.map(normalizeFinding) : [];
  const operations = Array.isArray(payload.operations) ? payload.operations : [];

  return {
    executive_summary: String(payload.executive_summary || '').trim(),
    findings,
    operations
  };
}

export function buildSkillsSummary(skills, options = {}) {
  const maxSkills = Number.isInteger(options.maxSkills) ? options.maxSkills : MAX_SKILLS_FOR_SELECTION;
  const maxDescriptionChars = Number.isInteger(options.maxDescriptionChars)
    ? options.maxDescriptionChars
    : MAX_SKILL_DESCRIPTION_CHARS;

  return (Array.isArray(skills) ? skills : [])
    .slice(0, Math.max(0, maxSkills))
    .map((skill, index) => {
      const title = String(skill?.title || `Skill ${index}`);
      const desc = String(skill?.short_description || '').trim();
      const summary = desc.length > maxDescriptionChars ? `${desc.slice(0, maxDescriptionChars)}...` : desc;
      return `${index}: "${title}" - ${summary}`;
    })
    .join('\n');
}

async function callGeminiGenerateContent({
  apiKey,
  model,
  systemPrompt,
  userPrompt,
  temperature = 0.4,
  maxOutputTokens = 8192,
  fetchFn = fetch
}) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const response = await fetchFn(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
      systemInstruction: { parts: [{ text: systemPrompt }] },
      generationConfig: { temperature, maxOutputTokens }
    })
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Gemini API ${response.status}: ${text.slice(0, 500)}`);
  }

  const payload = await response.json();
  const text = payload?.candidates?.[0]?.content?.parts?.map(part => part?.text || '').join('\n').trim() || '';
  if (!text) throw new Error('Gemini returned empty response');
  return text;
}

function buildSelectionSystemPrompt() {
  return [
    'You are a legal drafting assistant.',
    'Task:',
    '1. Determine if the document is a legal document.',
    '2. If legal, choose the 1-2 most relevant skills from the provided skill list.',
    'Return ONLY JSON in one of these formats:',
    '{"isLegal": true, "skills": [5, 12]}',
    '{"isLegal": false, "reason": "brief reason"}'
  ].join('\n');
}

function buildSelectionUserPrompt(contractText, skillsSummary) {
  return [
    'Document:',
    '---',
    String(contractText || '').slice(0, MAX_DOC_CHARS_FOR_SELECTION),
    '---',
    '',
    'Skills list (index: title - summary):',
    skillsSummary,
    '',
    'Return only JSON.'
  ].join('\n');
}

function buildAnalysisSystemPrompt(selectedSkills, redlineCap) {
  const skillBody = selectedSkills
    .map(skill => String(skill?.full_markdown || `${skill?.title || 'Unknown Skill'}: ${skill?.short_description || ''}`))
    .join('\n\n---\n\n');

  return [
    'You are an expert legal drafting assistant.',
    'Use the specialized skill instructions below to analyze the contract.',
    '',
    skillBody,
    '',
    'Return ONLY valid JSON with these keys:',
    '- executive_summary: string',
    '- findings: array of finding objects',
    '- operations: array of document operations',
    '',
    'Findings object fields:',
    '- category: critical|high|medium|low|drafting|optional|user_input',
    '- title',
    '- section',
    '- issue',
    '- suggestion',
    '- reasoning',
    '',
    'Operation types:',
    '- comment: { "type":"comment","targetRef":"P12","target":"exact paragraph text","textToComment":"exact substring","commentContent":"text" }',
    '- highlight: { "type":"highlight","targetRef":"P12","target":"exact paragraph text","textToHighlight":"exact substring","color":"yellow|green|cyan|magenta|blue|red" }',
    '- redline: { "type":"redline","targetRef":"P12","target":"exact paragraph text","modified":"replacement text" }',
    '',
    'Rules:',
    '- targetRef must map to paragraph labels from the provided [P#] list.',
    '- target must be the exact paragraph text for that label.',
    '- Include comments for key risk explanations.',
    `- Include redlines for high-impact language changes, with at most ${redlineCap} redline operations.`,
    '- Keep operations practical and concise.'
  ].join('\n');
}

function buildAnalysisUserPrompt({ contractText, paragraphs, redlineCap }) {
  const paragraphLines = (Array.isArray(paragraphs) ? paragraphs : [])
    .map(p => `[P${p.index}] ${p.text}`)
    .join('\n');

  return [
    'Contract text:',
    '---',
    String(contractText || '').slice(0, MAX_DOC_CHARS_FOR_ANALYSIS),
    '---',
    '',
    'Paragraph map (for precise operation targeting):',
    paragraphLines,
    '',
    `Generate findings and operations. Keep redlines to <= ${redlineCap}.`,
    'Return only JSON.'
  ].join('\n');
}

export async function selectSkillsForDocument({
  apiKey,
  contractText,
  skills,
  fetchFn = fetch
}) {
  const summary = buildSkillsSummary(skills, {
    maxSkills: MAX_SKILLS_FOR_SELECTION,
    maxDescriptionChars: MAX_SKILL_DESCRIPTION_CHARS
  });

  const rawText = await callGeminiGenerateContent({
    apiKey,
    model: GEMINI_MODELS.SKILL_SELECTION,
    systemPrompt: buildSelectionSystemPrompt(),
    userPrompt: buildSelectionUserPrompt(contractText, summary),
    temperature: 0.2,
    maxOutputTokens: 1024,
    fetchFn
  });

  const parsed = parseModelJsonObject(rawText);
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Skill selection returned invalid payload');
  }

  const isLegal = Boolean(parsed.isLegal);
  const reason = String(parsed.reason || '').trim();
  const indices = Array.isArray(parsed.skills)
    ? parsed.skills.map(value => Number(value)).filter(index => Number.isInteger(index) && index >= 0 && index < skills.length)
    : [];
  const uniqueIndices = [...new Set(indices)].slice(0, 2);
  const selectedSkills = uniqueIndices.map(index => skills[index]).filter(Boolean);

  return {
    isLegal,
    reason,
    selectedSkillIndices: uniqueIndices,
    selectedSkills,
    rawResponse: rawText
  };
}

export async function analyzeDocumentWithSkills({
  apiKey,
  contractText,
  paragraphs,
  selectedSkills,
  redlineCap,
  fetchFn = fetch
}) {
  const rawText = await callGeminiGenerateContent({
    apiKey,
    model: GEMINI_MODELS.ANALYSIS,
    systemPrompt: buildAnalysisSystemPrompt(selectedSkills, redlineCap),
    userPrompt: buildAnalysisUserPrompt({
      contractText,
      paragraphs,
      redlineCap
    }),
    temperature: 0.4,
    maxOutputTokens: 8192,
    fetchFn
  });

  return {
    ...parseAnalysisPayload(rawText),
    rawResponse: rawText
  };
}

