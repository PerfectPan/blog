import { codeToHtml, init, isSupportedLanguage, type Theme } from '@pierre/highlights/core';
import wasmUrl from '@pierre/highlights/highlights.wasm?url';
import vitesseDark from '@pierre/highlights/themes/vitesse-dark';
import vitesseLight from '@pierre/highlights/themes/vitesse-light';

let enginePromise: Promise<void> | null = null;

/** Diff +/- lines inherit the plain foreground in the bundled Vitesse themes;
 *  give them the red/green Shiki's Vitesse rendered. */
function withDiffColors(theme: Theme, plus: string, minus: string): Theme {
  return {
    ...theme,
    style: {
      ...theme.style,
      syntax: {
        ...theme.style.syntax,
        'diff.plus': { color: plus },
        'diff.minus': { color: minus }
      }
    }
  };
}

const themes = {
  light: withDiffColors(vitesseLight, '#22863a', '#b31d28'),
  dark: withDiffColors(vitesseDark, '#85e89d', '#fdaeb7')
};

async function loadWasmModule(): Promise<WebAssembly.Module> {
  const response = await fetch(wasmUrl);
  if (!response.ok) {
    throw new Error(`Failed to fetch highlights WASM (${response.status})`);
  }
  const contentType = response.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase();
  if (contentType === 'application/wasm' && typeof WebAssembly.compileStreaming === 'function') {
    return WebAssembly.compileStreaming(response);
  }
  return WebAssembly.compile(await response.arrayBuffer());
}

function ensureInitialized() {
  // Load @pierre/highlights/core and stream the raw .wasm binary instead of
  // importing the root entrypoint (which re-exports all bundled themes and
  // base64-inlines the WASM). Clear the cached promise on failure so later
  // messages can recover from a transient fetch error.
  if (!enginePromise) {
    enginePromise = loadWasmModule()
      .then((wasmModule) => {
        init(wasmModule);
      })
      .catch((error) => {
        enginePromise = null;
        throw error;
      });
  }
  return enginePromise;
}

export type HighlightRequest = { id: number; code: string; lang: string };
export type HighlightResponse = { id: number; html: string | null };

const decoder = new TextDecoder();

self.addEventListener('message', async (event: MessageEvent<HighlightRequest>) => {
  const { id, code, lang } = event.data;
  let html: string | null = null;
  try {
    if (isSupportedLanguage(lang)) {
      await ensureInitialized();
      // The returned bytes view into WASM memory that the next call
      // overwrites — decode before posting the message.
      html = decoder.decode(
        codeToHtml(code, {
          lang,
          themes,
          cssVariablePrefix: '--shiki-'
        })
      );
    }
  } catch {
    // Plain code remains readable if the engine or highlighting fails.
  }
  self.postMessage({ id, html } satisfies HighlightResponse);
});
