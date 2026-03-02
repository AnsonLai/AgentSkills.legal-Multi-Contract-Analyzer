function getById(id) {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing required element: #${id}`);
  return node;
}

function getStatusLabel(status) {
  const value = String(status || '').trim();
  if (!value) return 'Unknown';
  return value
    .replace(/([A-Z])/g, ' $1')
    .replace(/^\w/, char => char.toUpperCase())
    .trim();
}

function getSummaryExcerpt(summary) {
  const text = String(summary || '').trim();
  if (!text) return 'No summary yet';
  return text.length > 88 ? `${text.slice(0, 88)}...` : text;
}

function createButton(label, action, docId, disabled = false) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'table-action-btn';
  button.dataset.docAction = action;
  button.dataset.docId = docId;
  button.disabled = disabled;
  button.textContent = label;
  return button;
}

function parseParagraphReference(value) {
  const text = String(value ?? '').trim();
  if (!text) return null;
  const match = text.match(/^P?(\d+)$/i);
  return match ? Number(match[1]) : null;
}

function extractParagraphReferences(text) {
  const matches = String(text ?? '').match(/P(\d+)/gi) || [];
  return matches
    .map(match => parseParagraphReference(match))
    .filter(ref => Number.isInteger(ref));
}

function normalizeMatchText(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function tokenizeMatchText(text) {
  const tokens = normalizeMatchText(text).split(' ').filter(token => token.length >= 4);
  return [...new Set(tokens)];
}

function getFindingSearchText(finding) {
  return [
    finding?.title,
    finding?.section,
    finding?.issue,
    finding?.suggestion,
    finding?.reasoning
  ]
    .map(value => String(value || '').trim())
    .filter(Boolean)
    .join(' ');
}

function getOperationSearchText(operation) {
  return [
    operation?.target,
    operation?.textToComment,
    operation?.textToHighlight,
    operation?.modified,
    operation?.commentContent,
    operation?.error
  ]
    .map(value => String(value || '').trim())
    .filter(Boolean)
    .join(' ');
}

function getOperationReferences(operation) {
  return [
    parseParagraphReference(operation?.targetRef),
    parseParagraphReference(operation?.targetEndRef),
    ...extractParagraphReferences(operation?.target)
  ].filter(ref => Number.isInteger(ref));
}

function getOperationMatchScore(finding, operation) {
  const findingRefs = extractParagraphReferences(finding?.section);
  const operationRefs = getOperationReferences(operation);

  if (findingRefs.length > 0 && operationRefs.some(ref => findingRefs.includes(ref))) {
    return 100;
  }

  const findingText = getFindingSearchText(finding);
  const operationText = getOperationSearchText(operation);
  if (!findingText || !operationText) return 0;

  const normalizedFinding = normalizeMatchText(findingText);
  const normalizedOperation = normalizeMatchText(operationText);
  if (!normalizedFinding || !normalizedOperation) return 0;

  if (normalizedFinding.includes(normalizedOperation) || normalizedOperation.includes(normalizedFinding)) {
    return 10;
  }

  const findingTokens = tokenizeMatchText(findingText);
  const operationTokens = tokenizeMatchText(operationText);
  if (findingTokens.length === 0 || operationTokens.length === 0) return 0;

  let overlap = 0;
  for (const token of operationTokens) {
    if (findingTokens.includes(token)) overlap += 1;
  }

  return overlap >= 3 ? overlap : 0;
}

function createOperationRow(row, compact = false) {
  const line = document.createElement('div');
  line.className = `operation-row ${row.success ? 'ok' : 'error'}${compact ? ' compact' : ''}`;

  const type = document.createElement('span');
  type.className = 'op-type';
  type.textContent = String(row.type || 'operation');
  line.appendChild(type);

  const target = document.createElement('span');
  target.className = 'op-target';
  target.textContent = row.target ? row.target.slice(0, compact ? 72 : 90) : '(no target)';
  line.appendChild(target);

  const status = document.createElement('span');
  status.className = 'op-status';
  status.textContent = row.success ? 'applied' : `failed${row.error ? `: ${row.error}` : ''}`;
  line.appendChild(status);

  return line;
}

function createDetailParagraph(text, className = '') {
  const line = document.createElement('p');
  if (className) line.className = className;
  line.textContent = text;
  return line;
}

function createFindingDetail(label, contentNodes, emptyText, open = false) {
  const detail = document.createElement('details');
  detail.className = 'finding-detail';
  detail.open = open;

  const summary = document.createElement('summary');
  summary.className = 'finding-detail-summary';
  summary.textContent = label;
  detail.appendChild(summary);

  const body = document.createElement('div');
  body.className = 'finding-detail-body';

  const nodes = Array.isArray(contentNodes)
    ? contentNodes.filter(Boolean)
    : (contentNodes ? [contentNodes] : []);

  if (nodes.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'muted';
    empty.textContent = emptyText;
    body.appendChild(empty);
  } else {
    body.append(...nodes);
  }

  detail.appendChild(body);
  return detail;
}

function createFindingAccordion(group, index) {
  const finding = group?.finding || {};
  const operations = Array.isArray(group?.operations) ? group.operations : [];
  const detail = document.createElement('details');
  detail.className = `finding-accordion ${finding.category || 'medium'}`;
  detail.dataset.findingIndex = String(index);

  const summary = document.createElement('summary');
  summary.className = 'finding-summary';

  const summaryMain = document.createElement('div');
  summaryMain.className = 'finding-summary-main';

  const title = document.createElement('h4');
  title.textContent = finding.title || 'Untitled finding';
  summaryMain.appendChild(title);

  const meta = document.createElement('p');
  meta.className = 'finding-summary-meta';
  meta.textContent = [
    String(finding.category || 'medium').toUpperCase(),
    finding.section ? String(finding.section) : '',
    `${operations.length} action${operations.length === 1 ? '' : 's'}`
  ]
    .filter(Boolean)
    .join(' • ');
  summaryMain.appendChild(meta);

  summary.appendChild(summaryMain);
  detail.appendChild(summary);

  const body = document.createElement('div');
  body.className = 'finding-accordion-body';

  const textNodes = [];
  if (finding.section) {
    textNodes.push(createDetailParagraph(`Section: ${finding.section}`, 'finding-line'));
  }
  if (finding.issue) {
    textNodes.push(createDetailParagraph(finding.issue, 'finding-line'));
  }

  body.appendChild(createFindingDetail('Text', textNodes, 'No finding text provided.', true));

  const suggestionNodes = finding.suggestion
    ? [createDetailParagraph(finding.suggestion, 'finding-line')]
    : [];
  body.appendChild(createFindingDetail('Suggestion', suggestionNodes, 'No suggestion provided.'));

  const reasoningNodes = finding.reasoning
    ? [createDetailParagraph(finding.reasoning, 'finding-line')]
    : [];
  body.appendChild(createFindingDetail('Why', reasoningNodes, 'No reasoning provided.'));

  const actionNodes = operations.map(operation => createOperationRow(operation, true));
  body.appendChild(createFindingDetail('Actions Applied', actionNodes, 'No linked actions applied.'));

  detail.appendChild(body);
  return detail;
}

export function pairOperationResultsToFindings(findings, operationResults) {
  const safeFindings = Array.isArray(findings) ? findings : [];
  const safeRows = Array.isArray(operationResults) ? operationResults : [];
  const groups = safeFindings.map(finding => ({
    finding,
    operations: []
  }));
  const unmatched = [];

  for (const row of safeRows) {
    let bestIndex = -1;
    let bestScore = 0;

    for (let i = 0; i < groups.length; i += 1) {
      const score = getOperationMatchScore(groups[i].finding, row);
      if (score > bestScore) {
        bestScore = score;
        bestIndex = i;
      }
    }

    if (bestIndex >= 0) {
      groups[bestIndex].operations.push(row);
    } else {
      unmatched.push(row);
    }
  }

  return {
    groups,
    unmatched
  };
}

export function getUiRefs() {
  return {
    leftPanel: getById('leftPanel'),
    apiKeyInput: getById('apiKeyInput'),
    saveApiKeyBtn: getById('saveApiKeyBtn'),
    sectionPromptSettings: getById('sectionPromptSettings'),
    promptSettingsCard: getById('promptSettingsCard'),
    promptSettingsMeta: getById('promptSettingsMeta'),
    modelSelect: getById('modelSelect'),
    companyContextInput: getById('companyContextInput'),
    extraGuidanceInput: getById('extraGuidanceInput'),
    savePromptSettingsBtn: getById('savePromptSettingsBtn'),
    clearPromptSettingsBtn: getById('clearPromptSettingsBtn'),
    skillsStatus: getById('skillsStatus'),
    loadSkillsBtn: getById('loadSkillsBtn'),
    skillsFileInput: getById('skillsFileInput'),
    docxFileInput: getById('docxFileInput'),
    dropZone: getById('dropZone'),
    fileMeta: getById('fileMeta'),
    analyzeBtn: getById('analyzeBtn'),
    analyzeSelectedBtn: getById('analyzeSelectedBtn'),
    downloadBtn: getById('downloadBtn'),
    downloadAllBtn: getById('downloadAllBtn'),
    batchSummaryStats: getById('batchSummaryStats'),
    batchTableHost: getById('batchTableHost'),
    statusBanner: getById('statusBanner'),
    selectedSkills: getById('selectedSkills'),
    summaryText: getById('summaryText'),
    findingsList: getById('findingsList'),
    logOutput: getById('logOutput'),
    skillSelectionStatus: getById('skillSelectionStatus'),
    sectionSkillSelection: getById('sectionSkillSelection'),
    sectionSkillsSource: getById('sectionSkillsSource'),
    sectionUpload: getById('sectionUpload'),
    sectionBatchTable: getById('sectionBatchTable'),
    sectionActions: getById('sectionActions'),
    sectionSelectedSkills: getById('sectionSelectedSkills'),
    sectionSummary: getById('sectionSummary'),
    sectionFindings: getById('sectionFindings'),
    sectionEngineLog: getById('sectionEngineLog'),
    previewStatus: getById('previewStatus'),
    previewHost: getById('previewHost')
  };
}

export function setStatusBanner(refs, message, level = 'info') {
  refs.statusBanner.textContent = message;
  refs.statusBanner.dataset.level = level;
}

export function setSkillSelectionStatus(refs, message) {
  refs.skillSelectionStatus.textContent = message;
}

export function setPreviewStatus(refs, message, level = 'info') {
  refs.previewStatus.textContent = message;
  refs.previewStatus.dataset.level = level;
}

export function setPromptSettingsSummary(refs, settings, modelOptions = []) {
  const companyContext = String(settings?.companyContext || '').trim();
  const extraGuidance = String(settings?.extraGuidance || '').trim();
  const promptCount = [companyContext, extraGuidance].filter(Boolean).length;
  const selectedModel = modelOptions.find(option => option.value === settings?.model)?.label
    || String(settings?.model || 'Unknown model');
  const promptText = promptCount === 0
    ? 'no prompt guidance'
    : `${promptCount} prompt field${promptCount === 1 ? '' : 's'} set`;

  refs.promptSettingsMeta.textContent = `Model: ${selectedModel} • ${promptText}`;
}

export function appendLog(refs, message) {
  const line = `[${new Date().toLocaleTimeString()}] ${message}`;
  refs.logOutput.textContent += `${line}\n`;
  refs.logOutput.scrollTop = refs.logOutput.scrollHeight;
}

export function renderSelectedSkills(refs, skills) {
  refs.selectedSkills.replaceChildren();
  const list = Array.isArray(skills) ? skills : [];

  if (list.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'chip muted';
    empty.textContent = 'No skills selected yet';
    refs.selectedSkills.appendChild(empty);
    return;
  }

  for (const skill of list) {
    const chip = document.createElement('div');
    chip.className = 'chip';
    chip.textContent = String(skill?.title || 'Untitled skill');
    refs.selectedSkills.appendChild(chip);
  }
}

export function renderFindings(refs, analysis, operationResults = []) {
  refs.summaryText.textContent = analysis?.executive_summary || 'No summary available.';
  refs.findingsList.replaceChildren();

  const findings = Array.isArray(analysis?.findings) ? analysis.findings : [];
  const grouped = pairOperationResultsToFindings(findings, operationResults);

  const review = document.createElement('details');
  review.className = 'review-accordion';
  review.open = true;

  const summary = document.createElement('summary');
  summary.className = 'review-summary';

  const title = document.createElement('span');
  title.className = 'review-summary-title';
  title.textContent = `${findings.length} finding${findings.length === 1 ? '' : 's'}`;
  summary.appendChild(title);

  const meta = document.createElement('span');
  meta.className = 'review-summary-meta';
  meta.textContent = `${operationResults.length} action${operationResults.length === 1 ? '' : 's'}`;
  summary.appendChild(meta);

  review.appendChild(summary);

  const body = document.createElement('div');
  body.className = 'review-accordion-body';

  if (grouped.groups.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'muted';
    empty.textContent = 'No findings were returned.';
    body.appendChild(empty);
  } else {
    grouped.groups.forEach((group, index) => {
      body.appendChild(createFindingAccordion(group, index));
    });
  }

  if (grouped.unmatched.length > 0) {
    const extraActions = grouped.unmatched.map(operation => createOperationRow(operation, true));
    body.appendChild(createFindingDetail('Other Actions', extraActions, 'No other actions.', false));
  }

  review.appendChild(body);
  refs.findingsList.appendChild(review);
}

export function renderBatchSummary(refs, documents) {
  const rows = Array.isArray(documents) ? documents : [];
  if (rows.length === 0) {
    refs.batchSummaryStats.textContent = 'No documents queued';
    return;
  }

  const completed = rows.filter(job => job.status === 'done' || job.status === 'partial').length;
  const failed = rows.filter(job => job.status === 'failed').length;
  refs.batchSummaryStats.textContent = `${rows.length} queued • ${completed} completed • ${failed} failed`;
}

export function renderDocumentTable(refs, documents, selectedId) {
  refs.batchTableHost.replaceChildren();
  const rows = Array.isArray(documents) ? documents : [];

  if (rows.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'muted';
    empty.textContent = 'No DOCX files in the queue yet.';
    refs.batchTableHost.appendChild(empty);
    return;
  }

  const table = document.createElement('div');
  table.className = 'document-table';

  const header = document.createElement('div');
  header.className = 'document-row document-row-head';
  for (const title of ['Document', 'Status', 'Risk', 'Summary', 'Changes', 'Actions']) {
    const cell = document.createElement('div');
    cell.className = 'document-cell';
    cell.textContent = title;
    header.appendChild(cell);
  }
  table.appendChild(header);

  for (const job of rows) {
    const row = document.createElement('div');
    row.className = 'document-row document-row-body';
    if (job.id === selectedId) row.classList.add('selected');
    row.dataset.docId = job.id;

    const docCell = document.createElement('div');
    docCell.className = 'document-cell doc-name';
    docCell.textContent = job.fileName || 'document.docx';
    row.appendChild(docCell);

    const statusCell = document.createElement('div');
    statusCell.className = 'document-cell';
    const badge = document.createElement('span');
    badge.className = `status-badge ${String(job.status || 'queued')}`;
    badge.textContent = getStatusLabel(job.status);
    statusCell.appendChild(badge);
    row.appendChild(statusCell);

    const riskCell = document.createElement('div');
    riskCell.className = 'document-cell risk-cell';
    riskCell.textContent = job.maxRisk || 'none';
    row.appendChild(riskCell);

    const summaryCell = document.createElement('div');
    summaryCell.className = 'document-cell summary-cell';
    summaryCell.textContent = getSummaryExcerpt(job.summary);
    row.appendChild(summaryCell);

    const changesCell = document.createElement('div');
    changesCell.className = 'document-cell changes-cell';
    changesCell.textContent = `${Number(job.findingCount || 0)} findings / ${Number(job.operationCount || 0)} ops / ${Number(job.failedOperationCount || 0)} failed`;
    row.appendChild(changesCell);

    const actionsCell = document.createElement('div');
    actionsCell.className = 'document-cell actions-cell';
    actionsCell.appendChild(createButton('Preview', 'preview', job.id, !job.storage?.sourceKey));
    actionsCell.appendChild(
      createButton(
        'Download',
        'download',
        job.id,
        !(job.status === 'done' || job.status === 'partial')
      )
    );
    row.appendChild(actionsCell);

    table.appendChild(row);
  }

  refs.batchTableHost.appendChild(table);
}

export function setDropZoneActive(refs, active) {
  refs.dropZone.classList.toggle('active', Boolean(active));
}

export function setAnalyzeEnabled(refs, enabled) {
  refs.analyzeBtn.disabled = !enabled;
}

export function setAnalyzeSelectedEnabled(refs, enabled) {
  refs.analyzeSelectedBtn.disabled = !enabled;
}

export function setDownloadEnabled(refs, enabled) {
  refs.downloadBtn.disabled = !enabled;
}

export function setDownloadAllEnabled(refs, enabled) {
  refs.downloadAllBtn.disabled = !enabled;
}

export function computeVisibilityState({
  phase = 'needsUpload',
  hasDocument = false,
  hasSelectedSkills = false,
  hasAnalysis = false,
  hasOperationFailures = false,
  hasOperationRows = false,
  showSkillsSource = false,
  debug = {}
} = {}) {
  const showEngineLog = Boolean(debug.showEngineLog);
  const showOperationResultsInDebug = Boolean(debug.showOperationResults);
  const hasOperationsToShow = showOperationResultsInDebug || (hasOperationRows && hasOperationFailures);

  const isNeedsUpload = phase === 'needsUpload';
  const isReadyToAnalyze = phase === 'readyToAnalyze';
  const isSelectingSkills = phase === 'selectingSkills';
  const isAnalyzing = phase === 'analyzing';
  const isResults = phase === 'results';
  const isError = phase === 'error';

  return {
    statusBanner: !isSelectingSkills,
    promptSettings: !isSelectingSkills,
    skillSelection: isSelectingSkills,
    skillsSource: Boolean(showSkillsSource),
    upload: !isSelectingSkills && (isNeedsUpload || isReadyToAnalyze || isError),
    batchTable: !isSelectingSkills && hasDocument,
    actions: !isSelectingSkills && hasDocument && (isReadyToAnalyze || isAnalyzing || isResults || isError),
    selectedSkills: hasSelectedSkills && (isAnalyzing || isResults || isError),
    summary: hasAnalysis && (isResults || isError),
    findings: hasAnalysis && (isResults || isError),
    operationResults: (isResults || isError) && hasOperationsToShow,
    engineLog: showEngineLog
  };
}

export function updateLeftPanelVisibility(refs, visibility) {
  refs.leftPanel.classList.toggle('is-skill-selection', Boolean(visibility.skillSelection));
  refs.statusBanner.hidden = !visibility.statusBanner;
  refs.sectionPromptSettings.hidden = !visibility.promptSettings;
  refs.sectionSkillSelection.hidden = !visibility.skillSelection;
  refs.sectionSkillsSource.hidden = !visibility.skillsSource;
  refs.sectionUpload.hidden = !visibility.upload;
  refs.sectionBatchTable.hidden = !visibility.batchTable;
  refs.sectionActions.hidden = !visibility.actions;
  refs.sectionSelectedSkills.hidden = !visibility.selectedSkills;
  refs.sectionSummary.hidden = !visibility.summary;
  refs.sectionFindings.hidden = !visibility.findings;
  refs.sectionEngineLog.hidden = !visibility.engineLog;
}
