// Starts Chrome, Firefox and Safari and drives them through their built-in protocols.
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const WIDTH = 1440;
const HEIGHT = 900;
const APPS = {
  chrome: '/Applications/Google Chrome.app',
  firefox: '/Applications/Firefox.app',
  safari: '/Applications/Safari.app',
};
export const BROWSERS = Object.keys(APPS);

export const versionOf = (browser) =>
  execFileSync('defaults', ['read', `${APPS[browser]}/Contents/Info`, 'CFBundleShortVersionString'])
    .toString()
    .trim();

function freePort() {
  return new Promise((resolve) => {
    const server = createServer().listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

async function retry(action, ms = 20_000) {
  const end = Date.now() + ms;
  for (;;) {
    try {
      return await action();
    } catch (error) {
      if (Date.now() > end) throw error;
      await sleep(100);
    }
  }
}

function connect(url) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    const pending = new Map();
    let id = 0;
    const fail = (reason) => {
      for (const { reject } of pending.values()) reject(new Error(reason));
      pending.clear();
      reject(new Error(reason));
    };
    socket.onerror = () => fail('could not connect to the browser');
    socket.onclose = () => fail('the browser closed the connection');
    socket.onmessage = ({ data }) => {
      const message = JSON.parse(data);
      const call = pending.get(message.id);
      if (!call) return;
      pending.delete(message.id);
      if (message.error) call.reject(new Error(JSON.stringify(message)));
      else call.resolve(message.result);
    };
    socket.onopen = () =>
      resolve((method, params = {}) => {
        // Sending on a closed socket fails silently, which would leave the caller waiting.
        if (socket.readyState !== WebSocket.OPEN) {
          return Promise.reject(new Error('the browser closed the connection'));
        }
        id += 1;
        socket.send(JSON.stringify({ id, method, params }));
        return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
      });
  });
}

/** Starts an app with a throwaway profile. */
function start(browser, binary, args, profile) {
  const child = spawn(`${APPS[browser]}/Contents/MacOS/${binary}`, args, { stdio: 'ignore' });
  const exited = new Promise((resolve) => child.on('exit', resolve));
  child.on('error', () => {});
  return {
    pid: child.pid,
    async stop() {
      child.kill();
      await Promise.race([exited, sleep(5000)]);
      child.kill('SIGKILL');
      rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    },
  };
}

async function chrome(url, headless) {
  const profile = mkdtempSync(join(tmpdir(), 'spectrolite-chrome-'));
  const port = await freePort();
  const app = start(
    'chrome',
    'Google Chrome',
    [
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${profile}`,
      `--window-size=${WIDTH},${HEIGHT}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--use-mock-keychain',
      '--disable-background-networking',
      '--disable-component-update',
      ...(headless ? ['--headless=new'] : []),
      'about:blank',
    ],
    profile,
  );
  try {
    const call = await retry(async () => {
      const pages = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
      return connect(pages.find((page) => page.type === 'page').webSocketDebuggerUrl);
    });
    const evaluate = async (expression) => {
      const { result, exceptionDetails } = await call('Runtime.evaluate', {
        expression: `(async () => JSON.stringify(await (${expression})))()`,
        awaitPromise: true,
        userGesture: true,
      });
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? 'page error');
      return result.value === undefined ? undefined : JSON.parse(result.value);
    };
    await call('Page.navigate', { url });
    return {
      pid: app.pid,
      stop: app.stop,
      evaluate,
      click: (selector) => evaluate(`document.querySelector('${selector}').click()`),
      async pick(path) {
        const { root } = await call('DOM.getDocument');
        const { nodeId } = await call('DOM.querySelector', { nodeId: root.nodeId, selector: '#file' });
        await call('DOM.setFileInputFiles', { files: [path], nodeId });
      },
    };
  } catch (error) {
    await app.stop();
    throw error;
  }
}

async function firefox(url, headless) {
  const profile = mkdtempSync(join(tmpdir(), 'spectrolite-firefox-'));
  const prefs = {
    'app.update.enabled': false,
    'browser.aboutwelcome.enabled': false,
    'browser.shell.checkDefaultBrowser': false,
    'datareporting.policy.dataSubmissionEnabled': false,
    'toolkit.telemetry.reportingpolicy.firstRun': false,
  };
  writeFileSync(
    join(profile, 'user.js'),
    Object.entries(prefs).map(([key, value]) => `user_pref("${key}", ${value});\n`).join(''),
  );
  const port = await freePort();
  const app = start(
    'firefox',
    'firefox',
    [
      '--no-remote',
      '--profile', profile,
      '--remote-debugging-port', String(port),
      '--width', String(WIDTH),
      '--height', String(HEIGHT),
      ...(headless ? ['--headless'] : []),
    ],
    profile,
  );
  try {
    const call = await retry(() => connect(`ws://127.0.0.1:${port}/session`));
    await call('session.new', { capabilities: {} });
    const context = await retry(async () => (await call('browsingContext.getTree')).contexts[0].context);
    await call('browsingContext.navigate', { context, url, wait: 'complete' });
    const evaluate = async (expression) => {
      const { result, exceptionDetails } = await call('script.evaluate', {
        expression: `(async () => JSON.stringify(await (${expression})))()`,
        target: { context },
        awaitPromise: true,
        userActivation: true,
      });
      if (exceptionDetails) throw new Error(exceptionDetails.text);
      return result.value === undefined ? undefined : JSON.parse(result.value);
    };
    return {
      pid: app.pid,
      stop: app.stop,
      evaluate,
      click: (selector) => evaluate(`document.querySelector('${selector}').click()`),
      async pick(path) {
        const { nodes } = await call('browsingContext.locateNodes', {
          context,
          locator: { type: 'css', value: '#file' },
        });
        await call('input.setFiles', {
          context,
          element: { sharedId: nodes[0].sharedId },
          files: [path],
        });
      },
    };
  } catch (error) {
    await app.stop();
    throw error;
  }
}

async function safari(url, headless) {
  if (headless) throw new Error('Safari cannot run without a window');
  const port = await freePort();
  const driver = spawn('safaridriver', ['-p', String(port)], { stdio: 'ignore' });
  let session;
  const call = async (method, path, body) => {
    const response = await fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      ...(body ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}),
    });
    const { value } = await response.json();
    if (!response.ok) throw new Error(`Safari: ${value.message ?? value.error}`);
    return value;
  };
  const stop = async () => {
    if (session) await call('DELETE', session).catch(() => {});
    driver.kill();
  };
  try {
    await retry(() => call('GET', '/status'));
    const created = await call('POST', '/session', {
      capabilities: { alwaysMatch: { browserName: 'safari' } },
    });
    session = `/session/${created.sessionId}`;
    await call('POST', `${session}/timeouts`, { script: 300_000, pageLoad: 30_000 });
    await call('POST', `${session}/window/rect`, { x: 0, y: 30, width: WIDTH, height: HEIGHT });
    await call('POST', `${session}/url`, { url });
    const find = async (selector) =>
      Object.values(
        await call('POST', `${session}/element`, { using: 'css selector', value: selector }),
      )[0];
    return {
      stop,
      async evaluate(expression) {
        const { value, error } = await call('POST', `${session}/execute/async`, {
          script: `const done = arguments[arguments.length - 1];
            (async () => JSON.stringify(await (${expression})))().then(
              (value) => done({ value: value ?? null }), (error) => done({ error: String(error) }));`,
          args: [],
        });
        if (error) throw new Error(error);
        return value === null ? undefined : JSON.parse(value);
      },
      click: async (selector) =>
        call('POST', `${session}/element/${await find(selector)}/click`, {}),
      pick: async (path) =>
        call('POST', `${session}/element/${await find('#file')}/value`, { text: path }),
    };
  } catch (error) {
    await stop();
    throw error;
  }
}

/** Opens spectrolite in a new browser and waits until it can take a file. */
export async function launch(browser, url, { headless = false } = {}) {
  const page = await { chrome, firefox, safari }[browser](url, headless);
  try {
    await retry(async () => {
      const ready = await page.evaluate(
        `document.readyState === 'complete' && Boolean(window.__perf)`,
      );
      if (!ready) throw new Error('spectrolite did not open');
    });
    return page;
  } catch (error) {
    await page.stop();
    throw error;
  }
}
