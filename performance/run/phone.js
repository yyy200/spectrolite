// Runs on the iPhone, after probe.js and before spectrolite's own code. It asks the Mac for a job, does
// it, sends the result and opens a new page for the next one. phone.mjs is the other side.
(() => {
  const TIMEOUT_MS = 300_000;
  /** Low Power Mode limits Safari to 30 frames a second, which is 33 ms a frame. */
  const SLOW_FRAME_MS = 25;
  const REST_MS = 2000;
  /** The loop below takes 40 ms in Safari on an M5 Pro, and 200 ms without the compiler. */
  const SLOW_LOOP_MS = 130;
  const byId = (id) => document.getElementById(id);
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const build = new URLSearchParams(location.search).get('wasm');

  // Survives reloads and crashes, but isn't shared with other tabs.
  const client = sessionStorage.client ?? String(Math.random());
  sessionStorage.client = client;

  /** Spectrolite's player, which the phone only lets play after a tap. */
  let audio;
  const { Audio } = window;
  window.Audio = function (...args) {
    audio = new Audio(...args);
    return audio;
  };

  async function send(action, body = {}) {
    const response = await fetch(`/phone/${action}`, {
      method: 'POST',
      body: JSON.stringify({ client, ...body }),
    });
    if (!response.ok) throw new Error('the Mac no longer expects this page');
    return response.json();
  }

  let panel;
  function show(text, button) {
    if (!panel) {
      panel = document.createElement('div');
      panel.style.cssText =
        'position:fixed;inset:0;z-index:99;display:flex;flex-direction:column;align-items:center;' +
        'justify-content:center;gap:24px;padding:24px;text-align:center;background:#fff;color:#191919;' +
        'font:18px/1.4 system-ui;white-space:pre-line';
      document.body.append(panel);
    }
    panel.hidden = false;
    panel.style.display = 'flex';
    panel.replaceChildren(document.createTextNode(text));
    if (!button) return undefined;
    const element = document.createElement('button');
    element.id = 'phone-button';
    element.textContent = button;
    element.style.cssText = 'font:600 20px system-ui;padding:16px 32px';
    panel.append(element);
    return new Promise((resolve) => element.addEventListener('click', resolve, { once: true }));
  }
  const hide = () => (panel.style.display = 'none');

  /** A tap lets this one audio element play from then on, whatever it plays later. */
  async function unlockAudio() {
    // A tenth of a second of silence: 800 samples of 8 bits at 8 kHz.
    const wav = new DataView(new ArrayBuffer(844));
    const text = (at, value) => [...value].forEach((c, i) => wav.setUint8(at + i, c.charCodeAt(0)));
    text(0, 'RIFF');
    wav.setUint32(4, 836, true);
    text(8, 'WAVEfmt ');
    wav.setUint32(16, 16, true);
    wav.setUint16(20, 1, true);
    wav.setUint16(22, 1, true);
    wav.setUint32(24, 8000, true);
    wav.setUint32(28, 8000, true);
    wav.setUint16(32, 1, true);
    wav.setUint16(34, 8, true);
    text(36, 'data');
    wav.setUint32(40, 800, true);
    new Uint8Array(wav.buffer, 44).fill(128);
    audio.src = URL.createObjectURL(new Blob([wav], { type: 'audio/wav' }));
    await Promise.race([audio.play().catch(() => {}), sleep(1000)]);
    audio.pause();
  }

  let interrupted = document.hidden;
  let onInterrupt = () => {};
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) return;
    interrupted = true;
    onInterrupt();
  });

  const open = (next) => location.replace(`/spectrolite/?wasm=${next}`);

  /** Gives spectrolite a file the way the file picker does. */
  function pick(file) {
    const transfer = new DataTransfer();
    transfer.items.add(file);
    __perf.newLoad();
    byId('file').files = transfer.files;
    byId('file').dispatchEvent(new Event('change', { bubbles: true }));
  }

  /** Records one motion, and makes sure that the view really moved. */
  async function move({ motion, scale }, ms) {
    const seen = new Set();
    const timer = setInterval(() => seen.add(byId('time-axis').textContent), 100);
    const idle = await __perf.idle();
    seen.clear();
    const intervals = await __perf.motion(motion, scale === 'log', ms);
    clearInterval(timer);
    if (motion !== 'playback' && seen.size < 3) throw new Error('the view did not move');
    return { idle, intervals };
  }

  async function measure({ test, file: name, parts, motionMs }, file) {
    pick(file);
    if (test === 'speed' || test === 'js') return [await __perf.finished()];
    if (parts[0].motion === 'loading') {
      const { intervals, ...rest } = await __perf.panWhileLoading();
      return [{ idle: await __perf.idle(), intervals, ...rest }];
    }
    const load = await __perf.finished();
    if (test === 'length') {
      // Moving around shows that the graphics memory is still there.
      return [{ ...load, ...(await move({ motion: 'pan', scale: 'linear' }, 2000)) }];
    }
    const results = [];
    for (const part of parts) {
      if (part.motion === 'playback' && byId('play').textContent === 'Play') byId('play').click();
      results.push(await move(part, motionMs));
      if (part.motion === 'playback' && (byId('play').textContent !== 'Pause' || !audio.currentTime)) {
        throw new Error('playback did not start');
      }
    }
    return results;
  }

  async function work({ job, number, total }) {
    const { id, test, file: name, size } = job;
    show(`Job ${number} of ${total}\nGetting the file…`);
    // The longest files stay on the Mac and are read in pieces, so that they don't fill the memory
    // that this test is about. A file picked on the phone is read from its storage in the same way.
    const file =
      test === 'length'
        ? new File(['x'], `remote|${name}|${size}`, { type: 'audio/mpeg' })
        : new File([await (await fetch(`/files/${name}`)).blob()], `${name}.mp3`, { type: 'audio/mpeg' });
    if (test !== 'length' && file.size !== size) throw new Error('the file did not arrive whole');
    hide();
    await sleep(REST_MS);
    await send('begin', { id });

    const problem = new Promise((_, reject) => {
      onInterrupt = () => reject(new Error('interrupted'));
      if (interrupted) onInterrupt();
      byId('canvas').addEventListener('webglcontextlost', () =>
        reject(new Error('the graphics memory was taken away')),
      );
      setTimeout(() => reject(new Error('the page took too long')), TIMEOUT_MS);
    });
    let report;
    try {
      report = { results: await Promise.race([measure(job, file), problem]) };
    } catch (error) {
      report = interrupted ? { interrupted } : { error: error.message };
    }
    const next = await send('result', { id, ...report });
    if (interrupted) {
      await show('The test was interrupted. Keep this page open and the phone unlocked.', 'Continue');
    }
    if (next.done) show('All done. You can close this page.');
    else open(next.build);
  }

  /** Whether Safari compiles this page's code. Without that, the times would mean nothing. */
  function compiles() {
    let best = Infinity;
    for (let attempt = 0; attempt < 5; attempt++) {
      const began = performance.now();
      let value = 1;
      for (let i = 0; i < 10_000_000; i++) value = (value * 31 + i) | 0;
      // Using the value stops the loop from being optimised away.
      best = Math.min(best, performance.now() - began + (value === 0.5 ? 1 : 0));
    }
    return { ok: best < SLOW_LOOP_MS, ms: best };
  }

  async function run() {
    const speed = compiles();
    if (!speed.ok) {
      show(`Safari is running this page in its slow, protected mode, so nothing was measured. Check that the address starts with https and that Lockdown Mode is off. (${Math.round(speed.ms)} ms)`);
      return;
    }
    const idle = await __perf.idle();
    const middle = idle.sort((a, b) => a - b)[Math.floor(idle.length / 2)];
    const environment = { ...__perf.environment(), screen: [screen.width, screen.height], loopMs: speed.ms };
    const ask = () => send('next', { build, environment });
    let next = await ask();
    const audible = (reply) => reply.job?.parts.some(({ motion }) => motion === 'playback');
    if (next.start || audible(next)) {
      const slow = middle > SLOW_FRAME_MS ? ' Low Power Mode seems to be on, so turn it off first.' : '';
      const text = next.start
        ? `spectrolite performance test, ${next.total} jobs.${slow} Turn the volume down, then leave the phone alone until it says that it is done.`
        : 'The next job plays audio, which needs a tap.';
      await show(text, next.start ? 'Start' : 'Continue');
      await unlockAudio();
      if (next.start) {
        await send('start');
        next = await ask();
      }
    }
    if (next.done) show('All done. You can close this page.');
    else if (next.job) await work(next);
    else open(next.build);
  }

  addEventListener('load', async () => {
    try {
      await run();
    } catch (error) {
      await show(`Stopped: ${error.message}. Check that the script is still running on the Mac.`, 'Try again');
      location.reload();
    }
  });
})();
