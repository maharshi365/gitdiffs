import {
  CORE_CSS_ATTRIBUTE,
  DIFFS_TAG_NAME,
  FileDiff,
  type FileDiffMetadata,
  parsePatchFiles,
  wrapCoreCSS,
} from "@pierre/diffs";

const ROOT_ID = "github-diffs-codeview-root";
const STYLE_ID = "github-diffs-codeview-style";
const GITHUB_DIFF_SELECTORS = [
  "#files",
  "#diff",
  "[data-target='diff-layout.diffContainer']",
  "[data-testid='diff-layout-container']",
];

let lastRenderedKey = "";
let observer: MutationObserver | undefined;
let isRendering = false;
let renderedDiffs: FileDiff[] = [];
let cachedPatchUrl = "";
let cachedFiles: FileDiffMetadata[] | undefined;
const collapsedFiles = new Set<string>();

console.info("[GitHub Diffs Code View] content script loaded", window.location.href);

function isPullFilesPage(): boolean {
  return /^\/[^/]+\/[^/]+\/pull\/\d+\/(files|changes)\/?$/.test(window.location.pathname);
}

function getPatchUrl(): string {
  const patchUrl = new URL(window.location.href);
  patchUrl.pathname = patchUrl.pathname.replace(/\/(files|changes)\/?$/, ".patch");
  patchUrl.search = "";
  patchUrl.hash = "";
  return patchUrl.toString();
}

function getTheme(): "light" | "dark" {
  return document.documentElement.dataset.colorMode === "dark" ? "dark" : "light";
}

function findGitHubDiffContainer(): HTMLElement | null {
  for (const selector of GITHUB_DIFF_SELECTORS) {
    const element = document.querySelector<HTMLElement>(selector);
    if (element && element.id !== ROOT_ID) {
      return element;
    }
  }

  return null;
}

function ensureStyle(): void {
  if (document.getElementById(STYLE_ID)) return;

  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = `
    #${ROOT_ID} {
      box-sizing: border-box;
      display: block;
      margin: 0;
      padding: 16px;
      width: 100%;
    }

    #${ROOT_ID} .github-diffs-codeview-toolbar {
      align-items: center;
      background: var(--bgColor-default, var(--color-canvas-default, #fff));
      border: 1px solid var(--borderColor-default, var(--color-border-default, #d0d7de));
      border-radius: 8px;
      color: var(--fgColor-default, var(--color-fg-default, #24292f));
      display: flex;
      gap: 12px;
      justify-content: space-between;
      margin-bottom: 12px;
      padding: 12px 16px;
    }

    #${ROOT_ID} .github-diffs-codeview-actions {
      align-items: center;
      display: flex;
      gap: 8px;
    }

    #${ROOT_ID} .github-diffs-codeview-button {
      background: var(--button-default-bgColor-rest, var(--color-btn-bg, #f6f8fa));
      border: 1px solid var(--button-default-borderColor-rest, var(--color-btn-border, rgba(31, 35, 40, 0.15)));
      border-radius: 6px;
      color: var(--button-default-fgColor-rest, var(--color-btn-text, #24292f));
      cursor: pointer;
      font: inherit;
      font-size: 12px;
      font-weight: 600;
      line-height: 20px;
      padding: 5px 12px;
    }

    #${ROOT_ID} .github-diffs-codeview-button:hover {
      background: var(--button-default-bgColor-hover, var(--color-btn-hover-bg, #f3f4f6));
    }

    #${ROOT_ID} .github-diffs-codeview-file-toggle {
      margin-left: 8px;
      padding: 2px 8px;
    }

    #${ROOT_ID} .github-diffs-codeview-file {
      background: var(--bgColor-default, var(--color-canvas-default, #fff));
      border: 1px solid var(--borderColor-default, var(--color-border-default, #30363d));
      border-radius: 8px;
      overflow: hidden;
    }

    #${ROOT_ID} .github-diffs-codeview-file-header {
      align-items: center;
      background: var(--bgColor-muted, var(--color-canvas-subtle, #161b22));
      color: var(--fgColor-default, var(--color-fg-default, #f0f6fc));
      display: flex;
      gap: 12px;
      justify-content: space-between;
      min-height: 36px;
      padding: 8px 12px;
    }

    #${ROOT_ID} .github-diffs-codeview-file-name {
      font-family: ui-monospace, SFMono-Regular, SF Mono, Consolas, Liberation Mono, Menlo, monospace;
      font-size: 13px;
      font-weight: 600;
      margin: 0;
    }

    #${ROOT_ID} .github-diffs-codeview-file-stats {
      color: var(--fgColor-muted, var(--color-fg-muted, #8b949e));
      font-size: 12px;
      margin-left: auto;
    }

    #${ROOT_ID} .github-diffs-codeview-file-body {
      overflow: hidden;
    }

    #${ROOT_ID} .github-diffs-codeview-title {
      font-size: 14px;
      font-weight: 600;
      margin: 0;
    }

    #${ROOT_ID} .github-diffs-codeview-meta {
      color: var(--fgColor-muted, var(--color-fg-muted, #57606a));
      font-size: 12px;
      margin: 4px 0 0;
    }

    #${ROOT_ID} .github-diffs-codeview-files {
      display: grid;
      gap: 12px;
      transform-origin: top;
      will-change: height, opacity, transform;
    }

    #${ROOT_ID} .github-diffs-codeview-error {
      background: var(--bgColor-danger-muted, var(--color-danger-subtle, #ffebe9));
      border: 1px solid var(--borderColor-danger-muted, var(--color-danger-muted, #ff8182));
      border-radius: 8px;
      color: var(--fgColor-default, var(--color-fg-default, #24292f));
      padding: 12px 16px;
    }
  `;

  document.head.append(style);
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"]/g, (character) => {
    switch (character) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      default:
        return "&quot;";
    }
  });
}

function replaceGitHubDiffContainer(root: HTMLElement): void {
  const currentRoot = document.getElementById(ROOT_ID);
  if (currentRoot) {
    currentRoot.replaceWith(root);
    return;
  }

  const githubDiffContainer = findGitHubDiffContainer();
  if (githubDiffContainer) {
    githubDiffContainer.replaceWith(root);
    return;
  }

  const main = document.querySelector("main");
  if (!main) return;

  main.replaceChildren(root);
}

function createRoot(): HTMLElement {
  const root = document.createElement("section");
  root.id = ROOT_ID;
  root.setAttribute("aria-label", "Pull request diff rendered by Diffs");
  return root;
}

function ensureDiffsCoreStyle(fileContainer: HTMLElement): void {
  const shadowRoot = fileContainer.shadowRoot;
  if (!shadowRoot || shadowRoot.querySelector(`style[${CORE_CSS_ATTRIBUTE}]`)) return;

  const style = document.createElement("style");
  style.setAttribute(CORE_CSS_ATTRIBUTE, "");
  style.textContent = wrapCoreCSS("");
  shadowRoot.prepend(style);
}

function cleanupRenderedDiffs(): void {
  for (const diff of renderedDiffs) diff.cleanUp();
  renderedDiffs = [];
}

function getFileKey(file: FileDiffMetadata, index: number): string {
  return `${index}:${file.prevName ?? ""}->${file.name}`;
}

function getFileStats(file: FileDiffMetadata): { additions: number; deletions: number } {
  let additions = 0;
  let deletions = 0;

  for (const hunk of file.hunks) {
    additions += hunk.additionLines;
    deletions += hunk.deletionLines;
  }

  return { additions, deletions };
}

function animateBody(body: HTMLElement, expand: boolean): void {
  const startHeight = expand ? 0 : body.scrollHeight;
  const endHeight = expand ? body.scrollHeight : 0;

  body.style.height = `${startHeight}px`;
  body.style.opacity = expand ? "0" : "1";
  body.style.transition = "height 220ms ease, opacity 160ms ease";

  window.requestAnimationFrame(() => {
    body.style.height = `${endHeight}px`;
    body.style.opacity = expand ? "1" : "0";
  });

  window.setTimeout(() => {
    if (expand) {
      body.hidden = false;
      body.style.removeProperty("height");
      body.style.removeProperty("opacity");
    } else {
      body.hidden = true;
    }
    body.style.removeProperty("transition");
  }, 240);
}

function renderFileSection(fileList: HTMLElement, file: FileDiffMetadata, fileKey: string): void {
  const section = document.createElement("section");
  section.className = "github-diffs-codeview-file";

  const header = document.createElement("div");
  header.className = "github-diffs-codeview-file-header";

  const fileName = document.createElement("p");
  fileName.className = "github-diffs-codeview-file-name";
  fileName.textContent = file.name;

  const stats = getFileStats(file);
  const fileStats = document.createElement("span");
  fileStats.className = "github-diffs-codeview-file-stats";
  fileStats.textContent = `-${stats.deletions} +${stats.additions}`;

  const button = document.createElement("button");
  button.type = "button";
  button.className = "github-diffs-codeview-button github-diffs-codeview-file-toggle";

  const body = document.createElement("div");
  body.className = "github-diffs-codeview-file-body";
  body.hidden = collapsedFiles.has(fileKey);

  const fileContainer = document.createElement(DIFFS_TAG_NAME);
  body.append(fileContainer);

  const updateButton = (): void => {
    const collapsed = collapsedFiles.has(fileKey);
    button.textContent = collapsed ? "Open file" : "Close file";
    button.setAttribute("aria-expanded", String(!collapsed));
  };

  button.addEventListener("click", () => {
    const nextCollapsed = !collapsedFiles.has(fileKey);
    if (nextCollapsed) collapsedFiles.add(fileKey);
    else collapsedFiles.delete(fileKey);

    if (!nextCollapsed) body.hidden = false;
    updateButton();
    animateBody(body, !nextCollapsed);
  });

  updateButton();
  header.append(fileName, fileStats, button);
  section.append(header, body);
  fileList.append(section);

  const diff = new FileDiff({
    disableFileHeader: true,
    hunkSeparators: "line-info-basic",
    theme: getTheme() === "dark" ? "pierre-dark" : "pierre-light",
  });
  diff.render({ fileDiff: file, fileContainer });
  ensureDiffsCoreStyle(fileContainer);
  renderedDiffs.push(diff);
}

function renderFileList(fileList: HTMLElement, files: FileDiffMetadata[]): void {
  cleanupRenderedDiffs();
  fileList.replaceChildren();

  files.forEach((file, index) => {
    renderFileSection(fileList, file, getFileKey(file, index));
  });
}

function renderMessage(message: string, detail?: string): void {
  ensureStyle();
  cleanupRenderedDiffs();

  const root = createRoot();
  root.innerHTML = `
    <div class="github-diffs-codeview-toolbar">
      <div>
        <p class="github-diffs-codeview-title">${escapeHtml(message)}</p>
        ${detail ? `<p class="github-diffs-codeview-meta">${escapeHtml(detail)}</p>` : ""}
      </div>
    </div>
  `;

  replaceGitHubDiffContainer(root);
}

function renderError(error: unknown): void {
  ensureStyle();
  cleanupRenderedDiffs();

  const root = createRoot();
  const message = error instanceof Error ? error.message : "Unknown error";
  root.innerHTML = `
    <div class="github-diffs-codeview-error">
      <strong>Could not render Diffs code view.</strong>
      <div>${escapeHtml(message)}</div>
    </div>
  `;

  replaceGitHubDiffContainer(root);
}

async function fetchPatch(url: string): Promise<string> {
  const response = await chrome.runtime.sendMessage<
    { type: "fetchPatch"; url: string },
    { ok: boolean; status: number; text?: string; url?: string; error?: string }
  >({ type: "fetchPatch", url });

  if (!response) {
    throw new Error("No response from extension background worker.");
  }

  if (!response.ok) {
    throw new Error(response.error ?? `GitHub returned ${response.status} for ${response.url ?? url}`);
  }

  return response.text ?? "";
}

async function renderDiffs(): Promise<void> {
  if (!isPullFilesPage()) return;
  if (isRendering) return;

  console.info("[GitHub Diffs Code View] rendering PR diff", window.location.href);

  const renderKey = `${window.location.href}:${getTheme()}`;
  if (renderKey === lastRenderedKey && document.getElementById(ROOT_ID)) return;
  lastRenderedKey = renderKey;

  ensureStyle();
  renderMessage("Loading Diffs code view...", "Fetching GitHub patch data for this pull request.");
  isRendering = true;

  try {
    const patchUrl = getPatchUrl();
    const files = cachedPatchUrl === patchUrl && cachedFiles ? cachedFiles : undefined;
    const resolvedFiles = files ?? parsePatchFiles(await fetchPatch(patchUrl), window.location.pathname, true).flatMap(
      (parsedPatch) => parsedPatch.files,
    );
    cachedPatchUrl = patchUrl;
    cachedFiles = resolvedFiles;

    const root = createRoot();
    const fileList = document.createElement("div");
    fileList.className = "github-diffs-codeview-files";

    const toolbar = document.createElement("div");
    toolbar.className = "github-diffs-codeview-toolbar";
    toolbar.innerHTML = `
      <div>
        <p class="github-diffs-codeview-title">Diffs code view</p>
        <p class="github-diffs-codeview-meta">Rendering ${resolvedFiles.length} changed ${resolvedFiles.length === 1 ? "file" : "files"} from GitHub patch data.</p>
      </div>
    `;

    root.append(toolbar, fileList);
    replaceGitHubDiffContainer(root);
    renderFileList(fileList, resolvedFiles);
  } catch (error) {
    renderError(error);
  } finally {
    isRendering = false;
  }
}

function watchGitHubNavigation(): void {
  observer?.disconnect();
  observer = new MutationObserver(() => {
    window.requestAnimationFrame(() => {
      void renderDiffs();
    });
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });

  window.addEventListener("popstate", () => {
    lastRenderedKey = "";
    void renderDiffs();
  });
}

void renderDiffs();
watchGitHubNavigation();
