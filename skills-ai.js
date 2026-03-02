import {
  DEFAULT_GEMINI_MODEL,
  FINDING_CATEGORIES,
  GEMINI_MODEL_OPTIONS,
  GEMINI_MODELS,
  MAX_DOC_CHARS_FOR_ANALYSIS,
  MAX_DOC_CHARS_FOR_SELECTION,
  MAX_SKILLS_FOR_SELECTION,
  MAX_SKILL_DESCRIPTION_CHARS
} from './constants.js?v=2026-03-01-2';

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

function buildModelResponsePreview(rawText) {
  const normalized = String(rawText || '').replace(/\s+/g, ' ').trim();
  return normalized
    ? (normalized.length > 160 ? `${normalized.slice(0, 157)}...` : normalized)
    : '(empty response)';
}

function countPatternMatches(text, pattern) {
  return (String(text || '').match(pattern) || []).length;
}

function buildResponseShapeDebugInfo(rawText) {
  const text = String(rawText || '');
  const trimmed = text.trim();
  const hasCodeFence = /```(?:json)?/i.test(text);
  const hasClosingFence = countPatternMatches(text, /```/g) >= 2;
  const openBraceCount = countPatternMatches(text, /\{/g);
  const closeBraceCount = countPatternMatches(text, /\}/g);
  const openBracketCount = countPatternMatches(text, /\[/g);
  const closeBracketCount = countPatternMatches(text, /\]/g);
  const endsWithComma = /,\s*$/.test(trimmed);
  const endsWithOpenBracket = /\[\s*$/.test(trimmed);
  const endsWithOpenBrace = /\{\s*$/.test(trimmed);
  const looksTruncated = Boolean(
    (hasCodeFence && !hasClosingFence)
    || endsWithComma
    || endsWithOpenBracket
    || endsWithOpenBrace
    || openBraceCount > closeBraceCount
    || openBracketCount > closeBracketCount
  );

  return {
    hasCodeFence,
    hasClosingFence,
    endsWithComma,
    endsWithOpenBracket,
    endsWithOpenBrace,
    openBraceCount,
    closeBraceCount,
    openBracketCount,
    closeBracketCount,
    looksTruncated
  };
}

function getPartKind(part) {
  if (!part || typeof part !== 'object') return 'unknown';
  if (typeof part.text === 'string') return 'text';

  const keys = Object.keys(part);
  return keys[0] || 'unknown';
}

function buildGeminiDebugInfo(payload, text, context = {}) {
  const candidates = Array.isArray(payload?.candidates) ? payload.candidates : [];
  const firstCandidate = candidates[0] || {};
  const parts = Array.isArray(firstCandidate?.content?.parts) ? firstCandidate.content.parts : [];
  const responsePreview = buildModelResponsePreview(text);

  return {
    stage: String(context?.stage || '').trim() || 'unknown',
    model: String(context?.model || '').trim() || 'unknown',
    candidateCount: candidates.length,
    finishReason: String(firstCandidate?.finishReason || '').trim() || 'unknown',
    blockReason: String(payload?.promptFeedback?.blockReason || '').trim() || '',
    partCount: parts.length,
    textPartCount: parts.filter(part => typeof part?.text === 'string' && part.text.trim()).length,
    partKinds: parts.slice(0, 5).map(getPartKind),
    promptTokenCount: Number(payload?.usageMetadata?.promptTokenCount || 0),
    candidatesTokenCount: Number(payload?.usageMetadata?.candidatesTokenCount || 0),
    totalTokenCount: Number(payload?.usageMetadata?.totalTokenCount || 0),
    responseLength: String(text || '').length,
    responsePreview,
    ...buildResponseShapeDebugInfo(text)
  };
}

function attachDebugInfo(error, debugInfo) {
  if (!error || typeof error !== 'object' || !debugInfo) return error;
  error.debugInfo = {
    ...(error.debugInfo && typeof error.debugInfo === 'object' ? error.debugInfo : {}),
    ...debugInfo
  };
  return error;
}

function buildModelJsonParseError(rawText, context = {}) {
  const preview = buildModelResponsePreview(rawText);
  const responseShape = buildResponseShapeDebugInfo(rawText);
  const apiDebugInfo = context?.apiDebugInfo && typeof context.apiDebugInfo === 'object'
    ? context.apiDebugInfo
    : {};
  const debugInfo = {
    stage: String(context?.stage || '').trim() || 'unknown',
    model: String(context?.model || '').trim() || 'unknown',
    ...apiDebugInfo,
    candidateCount: Number.isInteger(apiDebugInfo?.candidateCount)
      ? apiDebugInfo.candidateCount
      : (Number.isInteger(context?.candidateCount) ? context.candidateCount : 0),
    parseCandidateCount: Number.isInteger(context?.parseCandidateCount)
      ? context.parseCandidateCount
      : 0,
    responseLength: String(rawText || '').length,
    responsePreview: preview,
    ...responseShape
  };

  const error = new Error(
    `Model response was not valid JSON. Try running the analysis again. Response preview: ${preview}`
  );
  error.debugInfo = debugInfo;
  return error;
}

export function parseModelJsonObject(rawText, context = {}) {
  const candidates = extractJsonCandidateBlocks(rawText);
  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate);
    } catch {
      // Try next candidate.
    }
  }
  throw buildModelJsonParseError(rawText, {
    ...context,
    parseCandidateCount: candidates.length
  });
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

export function parseAnalysisPayload(rawText, context = {}) {
  const parsed = parseModelJsonObject(rawText, context);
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

export function normalizeGeminiModel(value) {
  const candidate = String(value || '').trim();
  if (!candidate) return DEFAULT_GEMINI_MODEL;

  const supported = GEMINI_MODEL_OPTIONS.find(option => option.value === candidate);
  return supported ? supported.value : DEFAULT_GEMINI_MODEL;
}

export function buildUserSettingsPromptBlock(settings = {}) {
  const companyContext = String(settings?.companyContext || '').trim();
  const extraGuidance = String(settings?.extraGuidance || '').trim();

  if (!companyContext && !extraGuidance) {
    return '';
  }

  const lines = ['Additional user-provided guidance:'];
  if (companyContext) {
    lines.push(`- Company context: ${companyContext}`);
  }
  if (extraGuidance) {
    lines.push(`- Extra guidance: ${extraGuidance}`);
  }
  return lines.join('\n');
}

async function callGeminiGenerateContent({
  apiKey,
  model,
  stage = 'unknown',
  systemPrompt,
  userPrompt,
  temperature = 0.4,
  maxOutputTokens = 32768,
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
    throw attachDebugInfo(
      new Error(`Gemini API ${response.status}: ${text.slice(0, 500)}`),
      {
        stage,
        model: String(model || '').trim() || 'unknown',
        httpStatus: response.status,
        responseLength: String(text || '').length,
        responsePreview: buildModelResponsePreview(text),
        ...buildResponseShapeDebugInfo(text)
      }
    );
  }

  const payload = await response.json();
  const parts = Array.isArray(payload?.candidates?.[0]?.content?.parts)
    ? payload.candidates[0].content.parts
    : [];
  const text = parts
    .map(part => (typeof part?.text === 'string' ? part.text : ''))
    .join('\n')
    .trim();
  const debugInfo = buildGeminiDebugInfo(payload, text, { stage, model });

  if (!text) {
    throw attachDebugInfo(new Error('Gemini returned empty response'), debugInfo);
  }

  return {
    text,
    debugInfo
  };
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

function buildSystemPrompt(basePrompt, promptSettings) {
  const userSettingsBlock = buildUserSettingsPromptBlock(promptSettings);
  return userSettingsBlock ? `${basePrompt}\n\n${userSettingsBlock}` : basePrompt;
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
  model,
  promptSettings,
  fetchFn = fetch
}) {
  const summary = buildSkillsSummary(skills, {
    maxSkills: MAX_SKILLS_FOR_SELECTION,
    maxDescriptionChars: MAX_SKILL_DESCRIPTION_CHARS
  });
  const resolvedModel = normalizeGeminiModel(model || GEMINI_MODELS.SKILL_SELECTION);

  const rawText = await callGeminiGenerateContent({
    stage: 'skill-selection',
    apiKey,
    model: resolvedModel,
    systemPrompt: buildSystemPrompt(buildSelectionSystemPrompt(), promptSettings),
    userPrompt: buildSelectionUserPrompt(contractText, summary),
    temperature: 0.2,
    maxOutputTokens: 8192,
    fetchFn
  });

  const parsed = parseModelJsonObject(rawText.text, {
    stage: 'skill-selection',
    model: resolvedModel,
    apiDebugInfo: rawText.debugInfo
  });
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
    rawResponse: rawText.text
  };
}

export async function analyzeDocumentWithSkills({
  apiKey,
  contractText,
  paragraphs,
  selectedSkills,
  redlineCap,
  model,
  promptSettings,
  fetchFn = fetch
}) {
  const resolvedModel = normalizeGeminiModel(model || GEMINI_MODELS.ANALYSIS);
  const rawText = await callGeminiGenerateContent({
    stage: 'analysis',
    apiKey,
    model: resolvedModel,
    systemPrompt: buildSystemPrompt(buildAnalysisSystemPrompt(selectedSkills, redlineCap), promptSettings),
    userPrompt: buildAnalysisUserPrompt({
      contractText,
      paragraphs,
      redlineCap
    }),
    temperature: 0.4,
    maxOutputTokens: 32768,
    fetchFn
  });

  return {
    ...parseAnalysisPayload(rawText.text, {
      stage: 'analysis',
      model: resolvedModel,
      apiDebugInfo: rawText.debugInfo
    }),
    rawResponse: rawText.text
  };
}
