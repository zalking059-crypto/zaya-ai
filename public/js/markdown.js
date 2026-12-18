/**
 * Markdown rendering: marked -> DOMPurify -> highlight.js + copy buttons.
 * All three libraries are bundled locally (public/vendor/vendor.js), so the app
 * works offline and never loads third-party scripts at runtime.
 */

let configured = false;

function ensureConfigured() {
  if (configured) return;
  const { marked } = window;
  if (!marked) throw new Error('markdown library missing');
  marked.setOptions({ gfm: true, breaks: true, headerIds: false, mangle: false });
  configured = true;
}

/** Markdown -> sanitized HTML string. */
export function renderMarkdown(text) {
  ensureConfigured();
  const raw = window.marked.parse(text || '');
  return window.DOMPurify.sanitize(raw, {
    ADD_ATTR: ['target', 'rel'],
    FORBID_TAGS: ['style', 'iframe', 'form', 'input'],
    FORBID_ATTR: ['style', 'onerror', 'onload'],
  });
}

const LANG_LABELS = {
  js: 'JavaScript', javascript: 'JavaScript', ts: 'TypeScript', typescript: 'TypeScript',
  jsx: 'JSX', tsx: 'TSX', py: 'Python', python: 'Python', bash: 'Bash', sh: 'Shell',
  shell: 'Shell', json: 'JSON', html: 'HTML', xml: 'XML', css: 'CSS', scss: 'SCSS',
  sql: 'SQL', java: 'Java', c: 'C', cpp: 'C++', csharp: 'C#', go: 'Go', rust: 'Rust',
  php: 'PHP', rb: 'Ruby', kotlin: 'Kotlin', swift: 'Swift', yaml: 'YAML', yml: 'YAML',
  md: 'Markdown', diff: 'Diff', dockerfile: 'Dockerfile',
};

/**
 * Post-processes rendered markdown inside `root`:
 * syntax highlighting, code-block chrome, copy buttons, safe links.
 */
export function decorate(root, { copyLabel = 'Copy', copiedLabel = 'Copied' } = {}) {
  root.querySelectorAll('a[href]').forEach((a) => {
    a.setAttribute('target', '_blank');
    a.setAttribute('rel', 'noopener noreferrer');
  });

  root.querySelectorAll('pre').forEach((pre) => {
    if (pre.closest('.code-block')) return;
    const code = pre.querySelector('code');
    const match = (code?.className || '').match(/language-([\w+#.-]+)/i);
    const lang = (match?.[1] || '').toLowerCase();
    if (code && window.hljs) {
      try {
        window.hljs.highlightElement(code);
      } catch {
        /* highlighting is cosmetic - never break the message */
      }
    }

    const block = document.createElement('div');
    block.className = 'code-block';

    const head = document.createElement('div');
    head.className = 'code-head';

    const label = document.createElement('span');
    label.className = 'code-lang';
    label.textContent = LANG_LABELS[lang] || lang || 'code';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'code-copy';
    btn.innerHTML = '<svg viewBox="0 0 24 24"><use href="#i-copy"/></svg><span></span>';
    btn.querySelector('span').textContent = copyLabel;
    btn.addEventListener('click', async () => {
      const text = code ? code.textContent : pre.textContent;
      const ok = await copyText(text);
      btn.querySelector('span').textContent = ok ? copiedLabel : '×';
      setTimeout(() => (btn.querySelector('span').textContent = copyLabel), 1600);
    });

    head.append(label, btn);
    pre.parentNode.insertBefore(block, pre);
    block.append(head, pre);
  });
}

export async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {}
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}
