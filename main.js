import {
  APP_VERSION,
  DEFAULT_GEMINI_MODEL,
  DOCUMENT_STATUS_LABELS,
  GEMINI_MODEL_OPTIONS,
  OPERATION_BATCH_SIZE,
  REDLINE_CAP,
  STORAGE_KEYS
} from './constants.js?v=2026-03-01-2';
import {
  analyzeDocumentWithSkills,
  normalizeGeminiModel,
  selectSkillsForDocument
} from './skills-ai.js?v=2026-03-01-2';
import {
  applyOperationsInBatches,
  createArchiveBlob,
  downloadBlob,
  generateBlobFromZip,
  ingestDocxFile,
  loadDocxZipFromBlob,
  normalizeAndFilterOperations,
  renderPreviewFromZip
} from './docx-engine.js?v=2026-03-01-2';
import {
  createDocumentStore
} from './document-store.js?v=2026-03-01-2';
import {
  appendLog,
  computeVisibilityState,
  getUiRefs,
  renderBatchSummary,
  renderDocumentTable,
  renderFindings,
  renderSelectedSkills,
  setAnalyzeEnabled,
  setAnalyzeSelectedEnabled,
  setDownloadAllEnabled,
  setDownloadEnabled,
  setDropZoneActive,
  setPromptSettingsSummary,
  setPreviewStatus,
  setStatusBanner,
  updateLeftPanelVisibility
} from './ui.js?v=2026-03-01-2';

const AUTHOR_NAME = 'Gemini AI';
const SHOW_ENGINE_LOG = false;
const SHOW_OPERATION_RESULTS = false;

const RISK_ORDER = {
  critical: 6,
  high: 5,
  medium: 4,
  low: 3,
  drafting: 2,
  optional: 1,
  user_input: 0
};

const state = createAppState();

const flowState = {
  phase: 'needsUpload',
  showSkillsSource: false
};

function createJobId() {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `doc-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function createDocumentJob(file) {
  const id = createJobId();
  return {
    id,
    file,
    fileName: String(file?.name || 'document.docx'),
    status: 'queued',
    previewState: 'idle',
    summary: '',
    maxRisk: '',
    findingCount: 0,
    operationCount: 0,
    failedOperationCount: 0,
    storage: {
      sourceKey: `${id}:source`,
      resultKey: `${id}:result`,
      detailsKey: `${id}:details`
    },
    runtime: {
      zip: null,
      paragraphs: null,
      analysis: null,
      selectedSkills: null,
      operationResults: null,
      error: null
    }
  };
}

export function getDocumentRowSummary(job) {
  return {
    statusLabel: DOCUMENT_STATUS_LABELS[job?.status] || 'Unknown',
    summary: String(job?.summary || '').trim(),
    counts: {
      findings: Number(job?.findingCount || 0),
      operations: Number(job?.operationCount || 0),
      failedOperations: Number(job?.failedOperationCount || 0)
    }
  };
}

export function createAppState() {
  return {
    skills: [],
    documents: [],
    selectedDocumentId: null,
    batch: {
      isRunning: false,
      activeDocumentId: null
    },
    currentZip: null,
    currentFileName: '',
    analysis: null,
    store: null
  };
}

export function filterDocxFiles(fileList) {
  return Array.from(fileList || []).filter(file => /\.docx$/i.test(String(file?.name || '')));
}

function getRiskScore(category) {
  return RISK_ORDER[String(category || '').toLowerCase()] ?? -1;
}

function getHighestRisk(findings) {
  let highest = '';
  let score = -1;
  for (const finding of Array.isArray(findings) ? findings : []) {
    const nextScore = getRiskScore(finding?.category);
    if (nextScore > score) {
      highest = String(finding?.category || '').toLowerCase();
      score = nextScore;
    }
  }
  return highest;
}

export function updateJobForAnalysis(job, analysis) {
  const findings = Array.isArray(analysis?.findings) ? analysis.findings : [];
  const operations = Array.isArray(analysis?.operations) ? analysis.operations : [];

  job.summary = String(analysis?.executive_summary || '').trim();
  job.maxRisk = getHighestRisk(findings);
  job.findingCount = findings.length;
  job.operationCount = operations.length;
  return job;
}

export function getNextRunnableJob(documents) {
  return (Array.isArray(documents) ? documents : [])
    .find(job => job.status === 'queued' || job.status === 'retry') || null;
}

export function buildMarkedFileName(fileName) {
  return String(fileName || 'document.docx').replace(/\.docx$/i, '') + '-marked.docx';
}

export function canRenderSelectedPreview(job) {
  return Boolean(job?.storage?.resultKey || job?.storage?.sourceKey);
}

export function getSelectedAnalysisViewModel(payload) {
  const analysis = payload?.analysis && typeof payload.analysis === 'object' ? payload.analysis : payload;
  return {
    summary: String(analysis?.executive_summary || '').trim(),
    findings: Array.isArray(analysis?.findings) ? analysis.findings : [],
    selectedSkills: Array.isArray(payload?.selectedSkills) ? payload.selectedSkills : [],
    operationResults: Array.isArray(payload?.operationResults) ? payload.operationResults : []
  };
}

function getStoredApiKey() {
  try {
    return localStorage.getItem(STORAGE_KEYS.GEMINI_API_KEY) || '';
  } catch {
    return '';
  }
}

function setStoredApiKey(apiKey) {
  try {
    if (apiKey) localStorage.setItem(STORAGE_KEYS.GEMINI_API_KEY, apiKey);
    else localStorage.removeItem(STORAGE_KEYS.GEMINI_API_KEY);
  } catch {
    // Ignore storage errors.
  }
}

function normalizePromptSettings(settings = {}) {
  return {
    model: normalizeGeminiModel(settings?.model || DEFAULT_GEMINI_MODEL),
    companyContext: String(settings?.companyContext || '').trim(),
    extraGuidance: String(settings?.extraGuidance || '').trim()
  };
}

function getStoredPromptSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.PROMPT_SETTINGS);
    if (!raw) return normalizePromptSettings();
    return normalizePromptSettings(JSON.parse(raw));
  } catch {
    return normalizePromptSettings();
  }
}

function setStoredPromptSettings(settings) {
  try {
    localStorage.setItem(STORAGE_KEYS.PROMPT_SETTINGS, JSON.stringify(normalizePromptSettings(settings)));
  } catch {
    // Ignore storage errors.
  }
}

function clearStoredPromptSettings() {
  try {
    localStorage.removeItem(STORAGE_KEYS.PROMPT_SETTINGS);
  } catch {
    // Ignore storage errors.
  }
}

function getStoredPromptSettingsCollapsed() {
  try {
    return localStorage.getItem(STORAGE_KEYS.PROMPT_SETTINGS_COLLAPSED) === 'true';
  } catch {
    return false;
  }
}

function setStoredPromptSettingsCollapsed(collapsed) {
  try {
    if (collapsed) {
      localStorage.setItem(STORAGE_KEYS.PROMPT_SETTINGS_COLLAPSED, 'true');
    } else {
      localStorage.removeItem(STORAGE_KEYS.PROMPT_SETTINGS_COLLAPSED);
    }
  } catch {
    // Ignore storage errors.
  }
}

function populateModelSelect(refs) {
  refs.modelSelect.replaceChildren();
  for (const optionDef of GEMINI_MODEL_OPTIONS) {
    const option = document.createElement('option');
    option.value = optionDef.value;
    option.textContent = optionDef.label;
    refs.modelSelect.appendChild(option);
  }
}

function getCurrentPromptSettings(refs) {
  return normalizePromptSettings({
    model: refs.modelSelect.value,
    companyContext: refs.companyContextInput.value,
    extraGuidance: refs.extraGuidanceInput.value
  });
}

function syncPromptSettingsUi(refs, settings) {
  const normalized = normalizePromptSettings(settings);
  refs.modelSelect.value = normalized.model;
  refs.companyContextInput.value = normalized.companyContext;
  refs.extraGuidanceInput.value = normalized.extraGuidance;
  setPromptSettingsSummary(refs, normalized, GEMINI_MODEL_OPTIONS);
}

function getSelectedJob() {
  return state.documents.find(job => job.id === state.selectedDocumentId) || null;
}

function hasDocumentLoaded() {
  return state.documents.length > 0;
}

function hasCompletedDocuments() {
  return state.documents.some(job => job.status === 'done' || job.status === 'partial');
}

function canRunJob(job) {
  return Boolean(job) && (job.status === 'queued' || job.status === 'retry');
}

function getQueueLabel() {
  if (state.documents.length === 0) return 'No documents queued';
  const selectedJob = getSelectedJob();
  const selectedText = selectedJob ? ` • selected: ${selectedJob.fileName}` : '';
  return `${state.documents.length} document${state.documents.length === 1 ? '' : 's'} queued${selectedText}`;
}

function getSelectedHasAnalysis(job) {
  return Boolean(job && (job.summary || job.findingCount > 0 || job.operationCount > 0 || job.status === 'failed'));
}

function applyFlowVisibility(refs) {
  const selectedJob = getSelectedJob();
  const hasSelectedAnalysis = getSelectedHasAnalysis(selectedJob);
  const visibility = computeVisibilityState({
    phase: flowState.phase,
    hasDocument: hasDocumentLoaded(),
    hasSelectedSkills: Boolean(selectedJob && (selectedJob.findingCount > 0 || selectedJob.status === 'partial' || selectedJob.status === 'done')),
    hasAnalysis: getSelectedHasAnalysis(selectedJob),
    hasOperationFailures: Boolean(selectedJob?.failedOperationCount > 0),
    hasOperationRows: Boolean(selectedJob?.operationCount > 0),
    showSkillsSource: flowState.showSkillsSource,
    debug: {
      showEngineLog: SHOW_ENGINE_LOG,
      showOperationResults: SHOW_OPERATION_RESULTS
    }
  });
  updateLeftPanelVisibility(refs, visibility);

  refs.sectionUpload.hidden = false;
  refs.sectionBatchTable.hidden = !hasDocumentLoaded();
  refs.sectionActions.hidden = !hasDocumentLoaded();
  refs.sectionSelectedSkills.hidden = !hasSelectedAnalysis;
  refs.sectionSummary.hidden = !hasSelectedAnalysis;
  refs.sectionFindings.hidden = !hasSelectedAnalysis;
}

function refreshControls(refs) {
  const hasApiKey = Boolean(refs.apiKeyInput.value.trim());
  const hasSkills = Array.isArray(state.skills) && state.skills.length > 0;
  const selectedJob = getSelectedJob();
  const hasQueued = Boolean(getNextRunnableJob(state.documents));

  refs.fileMeta.textContent = getQueueLabel();
  setAnalyzeEnabled(refs, hasApiKey && hasSkills && hasQueued && !state.batch.isRunning);
  setAnalyzeSelectedEnabled(refs, hasApiKey && hasSkills && canRunJob(selectedJob) && !state.batch.isRunning);
  setDownloadEnabled(refs, Boolean(selectedJob && (selectedJob.status === 'done' || selectedJob.status === 'partial')));
  setDownloadAllEnabled(refs, hasCompletedDocuments());
  applyFlowVisibility(refs);
}

function renderQueue(refs) {
  renderBatchSummary(refs, state.documents);
  renderDocumentTable(refs, state.documents, state.selectedDocumentId);
  refreshControls(refs);
}

async function loadSkillsFromFetch() {
  const response = await fetch('./skills.json');
  if (!response.ok) {
    throw new Error(`Failed to load skills.json (${response.status})`);
  }
  const payload = await response.json();
  if (!Array.isArray(payload)) {
    throw new Error('skills.json must be a JSON array');
  }
  return payload;
}

async function loadSkillsFromFile(file) {
  const text = await file.text();
  const payload = JSON.parse(text);
  if (!Array.isArray(payload)) throw new Error('Selected file must contain a JSON array');
  return payload;
}

function clampAndOrderOperations(operations) {
  const normalized = normalizeAndFilterOperations(operations);
  let redlineCount = 0;
  const kept = [];

  for (const op of normalized) {
    if (op.type === 'redline') {
      redlineCount += 1;
      if (redlineCount > REDLINE_CAP) continue;
    }
    kept.push(op);
  }
  return kept;
}

function buildFallbackCommentOperations(findings, paragraphs) {
  if (!Array.isArray(findings) || findings.length === 0 || !Array.isArray(paragraphs) || paragraphs.length === 0) {
    return [];
  }

  return findings.slice(0, 10).map((finding, index) => {
    const paragraph = paragraphs[Math.min(index, paragraphs.length - 1)];
    const anchor = paragraph.text.slice(0, Math.min(80, paragraph.text.length));
    return {
      type: 'comment',
      targetRef: `P${paragraph.index}`,
      target: paragraph.text,
      textToComment: anchor,
      commentContent: [finding.title, finding.issue, finding.suggestion].filter(Boolean).join(' - ').slice(0, 500)
    };
  });
}

async function persistSourceBlob(job) {
  if (!job?.storage?.sourceKey || !job.file) return;
  const existing = await state.store.getBlob(job.storage.sourceKey);
  if (!existing) {
    await state.store.putBlob(job.storage.sourceKey, job.file);
  }
}

function getBlobAsFileLike(blob, fileName) {
  return {
    name: String(fileName || 'document.docx'),
    async arrayBuffer() {
      return blob.arrayBuffer();
    }
  };
}

async function prepareDocumentJob(job, refs) {
  await persistSourceBlob(job);
  if (job.runtime.zip && Array.isArray(job.runtime.paragraphs)) return;

  job.status = 'loading';
  if (job.id === state.selectedDocumentId) {
    setStatusBanner(refs, `Loading ${job.fileName}...`, 'info');
  }
  renderQueue(refs);

  const sourceBlob = await state.store.getBlob(job.storage.sourceKey);
  const source = sourceBlob ? getBlobAsFileLike(sourceBlob, job.fileName) : job.file;
  const { zip, paragraphs } = await ingestDocxFile(source);

  job.runtime.zip = zip;
  job.runtime.paragraphs = paragraphs;
}

async function persistJobResult(job, zip, details) {
  const resultBlob = zip
    ? await generateBlobFromZip(zip)
    : await state.store.getBlob(job.storage.sourceKey);

  if (resultBlob) {
    await state.store.putBlob(job.storage.resultKey, resultBlob);
  }
  await state.store.putJson(job.storage.detailsKey, details);
}

function releaseJobRuntime(job) {
  job.runtime.zip = null;
  job.runtime.paragraphs = null;
  job.runtime.analysis = null;
  job.runtime.selectedSkills = null;
  job.runtime.operationResults = null;
}

async function renderSelectedDocumentDetails(refs) {
  const selectedJob = getSelectedJob();
  if (!selectedJob) {
    state.analysis = null;
    renderSelectedSkills(refs, []);
    renderFindings(refs, { executive_summary: '', findings: [] }, []);
    applyFlowVisibility(refs);
    return;
  }

  const details = await state.store.getJson(selectedJob.storage.detailsKey);
  const viewModel = getSelectedAnalysisViewModel(details || {
    analysis: {
      executive_summary: selectedJob.summary,
      findings: [],
      operations: []
    },
    selectedSkills: [],
    operationResults: []
  });

  state.analysis = {
    executive_summary: viewModel.summary,
    findings: viewModel.findings,
    operations: []
  };
  renderSelectedSkills(refs, viewModel.selectedSkills);
  renderFindings(refs, {
    executive_summary: viewModel.summary,
    findings: viewModel.findings
  }, viewModel.operationResults);
  applyFlowVisibility(refs);
}

async function renderSelectedPreview(refs) {
  const selectedJob = getSelectedJob();
  if (!selectedJob) {
    refs.previewHost.replaceChildren();
    setPreviewStatus(refs, 'Select a queued document to preview its current version.', 'info');
    return;
  }

  const blob = await state.store.getBlob(selectedJob.storage.resultKey)
    || await state.store.getBlob(selectedJob.storage.sourceKey);

  if (!blob) {
    refs.previewHost.replaceChildren();
    setPreviewStatus(refs, 'Preview unavailable until the document is stored.', 'warn');
    return;
  }

  selectedJob.previewState = 'loading';
  try {
    const zip = await loadDocxZipFromBlob(blob);
    state.currentZip = zip;
    state.currentFileName = selectedJob.fileName;
    await renderPreviewFromZip(zip, refs.previewHost, message => setPreviewStatus(refs, message, 'info'));
    selectedJob.previewState = 'ready';
    setPreviewStatus(refs, 'Preview ready.', 'success');
  } catch (error) {
    selectedJob.previewState = 'error';
    setPreviewStatus(refs, `Preview unavailable: ${error?.message || String(error)}`, 'error');
    appendLog(refs, `Preview error: ${error?.message || String(error)}`);
  }
}

async function selectDocument(refs, documentId, preview = true) {
  state.selectedDocumentId = documentId;
  renderQueue(refs);
  await renderSelectedDocumentDetails(refs);
  if (preview) {
    await renderSelectedPreview(refs);
  }
}

function normalizeNoOpAnalysis(summaryText) {
  return {
    executive_summary: String(summaryText || '').trim(),
    findings: [],
    operations: []
  };
}

function logModelResponseDebugInfo(job, error) {
  const debugInfo = error?.debugInfo;
  if (!debugInfo) return;

  const fileName = String(job?.fileName || 'document.docx');
  const safeDebugContext = {
    fileName,
    jobId: String(job?.id || ''),
    ...debugInfo
  };

  console.groupCollapsed(`[AgentSkills] Gemini failure (${debugInfo.stage}) for ${fileName}`);
  console.error('[AgentSkills] Safe debug context JSON\n' + JSON.stringify(safeDebugContext, null, 2));
  console.error('Safe debug context', safeDebugContext);
  console.error(error);
  console.groupEnd();
}

async function runDocumentPipeline(job, refs) {
  const apiKey = refs.apiKeyInput.value.trim();
  if (!apiKey) {
    setStatusBanner(refs, 'Add a Gemini API key before running the batch.', 'warn');
    return;
  }
  if (!Array.isArray(state.skills) || state.skills.length === 0) {
    setStatusBanner(refs, 'Load skills.json before running the batch.', 'warn');
    return;
  }

  flowState.phase = 'analyzing';
  renderQueue(refs);

  try {
    await prepareDocumentJob(job, refs);
    const contractText = job.runtime.paragraphs.map(paragraph => paragraph.text).join('\n');
    const promptSettings = getCurrentPromptSettings(refs);

    job.status = 'selectingSkills';
    renderQueue(refs);
    if (job.id === state.selectedDocumentId) {
      setStatusBanner(refs, `Selecting skills for ${job.fileName}...`, 'info');
    }

    const selected = await selectSkillsForDocument({
      apiKey,
      contractText,
      skills: state.skills,
      model: promptSettings.model,
      promptSettings
    });

    if (!selected.isLegal || selected.selectedSkills.length === 0) {
      const reason = selected.reason || 'No relevant legal skills were selected for this document.';
      const analysis = normalizeNoOpAnalysis(reason);
      updateJobForAnalysis(job, analysis);
      job.failedOperationCount = 0;
      job.status = 'done';
      await persistJobResult(job, job.runtime.zip, {
        analysis,
        selectedSkills: [],
        operationResults: []
      });
      releaseJobRuntime(job);
      renderQueue(refs);
      if (job.id === state.selectedDocumentId) {
        setStatusBanner(refs, reason, 'warn');
        await renderSelectedDocumentDetails(refs);
        await renderSelectedPreview(refs);
      }
      return;
    }

    job.status = 'analyzing';
    job.runtime.selectedSkills = selected.selectedSkills;
    renderQueue(refs);
    if (job.id === state.selectedDocumentId) {
      setStatusBanner(refs, `Analyzing ${job.fileName}...`, 'info');
    }

    const analysis = await analyzeDocumentWithSkills({
      apiKey,
      contractText,
      paragraphs: job.runtime.paragraphs,
      selectedSkills: selected.selectedSkills,
      redlineCap: REDLINE_CAP,
      model: promptSettings.model,
      promptSettings
    });

    job.runtime.analysis = analysis;
    updateJobForAnalysis(job, analysis);

    let operations = clampAndOrderOperations(analysis.operations);
    if (operations.length === 0) {
      operations = clampAndOrderOperations(buildFallbackCommentOperations(analysis.findings, job.runtime.paragraphs));
      if (operations.length > 0) {
        job.operationCount = operations.length;
      }
    }

    let operationResults = [];

    if (operations.length > 0) {
      job.status = 'applying';
      renderQueue(refs);
      operationResults = await applyOperationsInBatches({
        zip: job.runtime.zip,
        operations,
        author: AUTHOR_NAME,
        batchSize: OPERATION_BATCH_SIZE,
        onProgress: progress => {
          if (job.id === state.selectedDocumentId) {
            setStatusBanner(
              refs,
              `Applying ${job.fileName}: batch ${progress.batchIndex}/${progress.totalBatches} (${progress.completed}/${progress.totalOperations})`,
              'info'
            );
          }
        },
        onLog: message => appendLog(refs, `[${job.fileName}] ${message}`)
      });
    }

    job.runtime.operationResults = operationResults;
    job.failedOperationCount = operationResults.filter(result => !result.success).length;
    if (operations.length > 0) {
      job.operationCount = operationResults.length;
    }
    job.status = job.failedOperationCount > 0 ? 'partial' : 'done';

    await persistJobResult(job, job.runtime.zip, {
      analysis,
      selectedSkills: selected.selectedSkills,
      operationResults
    });

    releaseJobRuntime(job);
    renderQueue(refs);

    if (job.id === state.selectedDocumentId) {
      const level = job.failedOperationCount > 0 ? 'warn' : 'success';
      const message = job.failedOperationCount > 0
        ? `Completed ${job.fileName} with ${job.failedOperationCount} failed operation(s).`
        : `Completed ${job.fileName}.`;
      setStatusBanner(refs, message, level);
      await renderSelectedDocumentDetails(refs);
      await renderSelectedPreview(refs);
    }
  } catch (error) {
    logModelResponseDebugInfo(job, error);
    const message = error?.message || String(error);
    job.status = 'failed';
    job.summary = message;
    job.runtime.error = message;
    await persistJobResult(job, job.runtime.zip, {
      analysis: normalizeNoOpAnalysis(message),
      selectedSkills: [],
      operationResults: []
    });
    releaseJobRuntime(job);
    renderQueue(refs);
    if (job.id === state.selectedDocumentId) {
      flowState.phase = 'error';
      setStatusBanner(refs, `Failed ${job.fileName}: ${message}`, 'error');
      await renderSelectedDocumentDetails(refs);
      await renderSelectedPreview(refs);
    }
  }
}

async function runBatchQueue(refs) {
  if (state.batch.isRunning) return;

  state.batch.isRunning = true;
  flowState.phase = 'analyzing';
  renderQueue(refs);

  try {
    let nextJob = getNextRunnableJob(state.documents);
    while (nextJob) {
      state.batch.activeDocumentId = nextJob.id;
      if (!state.selectedDocumentId) {
        state.selectedDocumentId = nextJob.id;
      }
      await runDocumentPipeline(nextJob, refs);
      nextJob = getNextRunnableJob(state.documents);
    }
    flowState.phase = state.documents.length > 0 ? 'results' : 'needsUpload';
    setStatusBanner(refs, 'Batch run complete.', 'success');
  } finally {
    state.batch.activeDocumentId = null;
    state.batch.isRunning = false;
    renderQueue(refs);
  }
}

async function downloadSelectedJob(refs) {
  const selectedJob = getSelectedJob();
  if (!selectedJob) return;
  const blob = await state.store.getBlob(selectedJob.storage.resultKey);
  if (!blob) return;

  const outputName = buildMarkedFileName(selectedJob.fileName);
  downloadBlob(blob, outputName);
  setStatusBanner(refs, `Downloaded ${outputName}`, 'success');
}

async function downloadAllJobs(refs) {
  const files = [];
  for (const job of state.documents) {
    const blob = await state.store.getBlob(job.storage.resultKey);
    if (!blob) continue;
    files.push({
      name: buildMarkedFileName(job.fileName),
      blob
    });
  }

  if (files.length === 0) return;

  const archiveBlob = await createArchiveBlob(files);
  downloadBlob(archiveBlob, 'legal-skill-redline-batch.zip');
  setStatusBanner(refs, `Downloaded ${files.length} marked document(s).`, 'success');
}

async function handleEnqueuedFiles(refs, files) {
  const docxFiles = filterDocxFiles(files);
  if (docxFiles.length === 0) {
    setStatusBanner(refs, 'Only .docx files are supported in this page.', 'error');
    return;
  }

  const newJobs = docxFiles.map(createDocumentJob);
  state.documents.push(...newJobs);
  for (const job of newJobs) {
    await persistSourceBlob(job);
  }

  if (!state.selectedDocumentId && newJobs[0]) {
    state.selectedDocumentId = newJobs[0].id;
  }

  flowState.phase = 'readyToAnalyze';
  renderQueue(refs);
  setStatusBanner(refs, `Queued ${newJobs.length} document(s).`, 'success');
  await renderSelectedDocumentDetails(refs);
  await renderSelectedPreview(refs);
}

function wireDropZone(refs) {
  const preventDefaults = event => {
    event.preventDefault();
    event.stopPropagation();
  };

  for (const eventName of ['dragenter', 'dragover']) {
    refs.dropZone.addEventListener(eventName, event => {
      preventDefaults(event);
      setDropZoneActive(refs, true);
    });
  }

  for (const eventName of ['dragleave', 'dragend', 'drop']) {
    refs.dropZone.addEventListener(eventName, event => {
      preventDefaults(event);
      setDropZoneActive(refs, false);
    });
  }

  refs.dropZone.addEventListener('drop', async event => {
    const files = event.dataTransfer?.files;
    if (files?.length) {
      await handleEnqueuedFiles(refs, files);
    }
  });

  refs.dropZone.addEventListener('click', () => refs.docxFileInput.click());
}

function wireBatchTable(refs) {
  refs.batchTableHost.addEventListener('click', async event => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;

    const actionButton = target.closest('[data-doc-action]');
    if (actionButton) {
      event.preventDefault();
      event.stopPropagation();
      const { docAction, docId } = actionButton.dataset;
      if (!docId) return;
      await selectDocument(refs, docId, false);
      if (docAction === 'preview') {
        await renderSelectedPreview(refs);
      } else if (docAction === 'download') {
        await downloadSelectedJob(refs);
      }
      return;
    }

    const row = target.closest('[data-doc-id]');
    if (!row) return;
    await selectDocument(refs, row.dataset.docId);
  });
}

async function init() {
  const refs = getUiRefs();
  state.store ??= await createDocumentStore();
  appendLog(refs, `App version ${APP_VERSION}`);

  populateModelSelect(refs);
  syncPromptSettingsUi(refs, getStoredPromptSettings());
  refs.promptSettingsCard.open = !getStoredPromptSettingsCollapsed();

  refs.apiKeyInput.value = getStoredApiKey();
  refs.apiKeyInput.addEventListener('input', () => refreshControls(refs));
  refs.saveApiKeyBtn.addEventListener('click', () => {
    setStoredApiKey(refs.apiKeyInput.value.trim());
    setStatusBanner(refs, 'API key saved locally for this browser.', 'success');
    refreshControls(refs);
  });

  refs.promptSettingsCard.addEventListener('toggle', () => {
    setStoredPromptSettingsCollapsed(!refs.promptSettingsCard.open);
  });
  refs.modelSelect.addEventListener('change', () => {
    setPromptSettingsSummary(refs, getCurrentPromptSettings(refs), GEMINI_MODEL_OPTIONS);
  });
  refs.companyContextInput.addEventListener('input', () => {
    setPromptSettingsSummary(refs, getCurrentPromptSettings(refs), GEMINI_MODEL_OPTIONS);
  });
  refs.extraGuidanceInput.addEventListener('input', () => {
    setPromptSettingsSummary(refs, getCurrentPromptSettings(refs), GEMINI_MODEL_OPTIONS);
  });
  refs.savePromptSettingsBtn.addEventListener('click', () => {
    const settings = getCurrentPromptSettings(refs);
    setStoredPromptSettings(settings);
    syncPromptSettingsUi(refs, settings);
    setStatusBanner(refs, 'Prompt settings saved locally for this browser.', 'success');
  });
  refs.clearPromptSettingsBtn.addEventListener('click', () => {
    clearStoredPromptSettings();
    syncPromptSettingsUi(refs, normalizePromptSettings());
    setStatusBanner(refs, 'Prompt settings cleared.', 'success');
  });

  refs.docxFileInput.addEventListener('change', async event => {
    const files = event.target.files;
    if (files?.length) {
      await handleEnqueuedFiles(refs, files);
    }
    refs.docxFileInput.value = '';
  });

  wireDropZone(refs);
  wireBatchTable(refs);

  refs.analyzeBtn.addEventListener('click', () => runBatchQueue(refs));
  refs.analyzeSelectedBtn.addEventListener('click', async () => {
    const selectedJob = getSelectedJob();
    if (!canRunJob(selectedJob)) return;
    await runDocumentPipeline(selectedJob, refs);
    flowState.phase = 'results';
    renderQueue(refs);
  });
  refs.downloadBtn.addEventListener('click', () => downloadSelectedJob(refs));
  refs.downloadAllBtn.addEventListener('click', () => downloadAllJobs(refs));

  refs.loadSkillsBtn.addEventListener('click', () => refs.skillsFileInput.click());
  refs.skillsFileInput.addEventListener('change', async event => {
    try {
      const file = event.target.files?.[0];
      if (!file) return;
      state.skills = await loadSkillsFromFile(file);
      refs.skillsStatus.textContent = `Loaded ${state.skills.length} skills from file`;
      refs.loadSkillsBtn.hidden = true;
      setStatusBanner(refs, 'skills.json loaded from local file.', 'success');
      flowState.showSkillsSource = false;
    } catch (error) {
      setStatusBanner(refs, `Failed to load skills file: ${error?.message || String(error)}`, 'error');
      flowState.showSkillsSource = true;
    } finally {
      refs.skillsFileInput.value = '';
      renderQueue(refs);
    }
  });

  try {
    state.skills = await loadSkillsFromFetch();
    refs.skillsStatus.textContent = `Loaded ${state.skills.length} skills`;
    refs.loadSkillsBtn.hidden = true;
    setStatusBanner(refs, 'Ready. Queue DOCX files to begin.', 'info');
    flowState.showSkillsSource = false;
  } catch (error) {
    refs.skillsStatus.textContent = 'skills.json fetch blocked in this browser context';
    refs.loadSkillsBtn.hidden = false;
    setStatusBanner(refs, 'Click "Load skills.json manually" if fetch is blocked (common on file://).', 'warn');
    appendLog(refs, `skills.json fetch failed: ${error?.message || String(error)}`);
    flowState.showSkillsSource = true;
  }

  renderSelectedSkills(refs, []);
  renderFindings(refs, { executive_summary: '', findings: [] }, []);
  renderQueue(refs);
  setPromptSettingsSummary(refs, getCurrentPromptSettings(refs), GEMINI_MODEL_OPTIONS);
  setPreviewStatus(refs, 'Select a document row to preview its current version.', 'info');
}

if (typeof document !== 'undefined') {
  init();
}
