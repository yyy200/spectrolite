// Runs in the page before spectrolite's own code. It watches from outside and changes no app code.
(() => {
  const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const byId = (id) => document.getElementById(id);

  /** The load being watched. Times are milliseconds from the moment the file was picked. */
  let load;
  function newLoad() {
    load = { start: undefined, tileUploaded: false, result: {} };
    load.drawn = new Promise((resolve) => (load.onDrawn = resolve));
    load.finished = new Promise((resolve, reject) => {
      load.onDone = resolve;
      load.onError = reject;
    });
    load.finished.catch(() => {});
  }
  newLoad();
  const since = () => performance.now() - load.start;

  // Capturing on the document runs before the app's own listener.
  document.addEventListener(
    'change',
    (event) => {
      if (event.target.id === 'file') load.start = performance.now();
    },
    true,
  );

  const gl = WebGL2RenderingContext.prototype;
  const { texSubImage2D, drawArrays } = gl;
  gl.texSubImage2D = function (...args) {
    // The colour map is a single row, tiles are not.
    if (load.start !== undefined && args[5] > 1) load.tileUploaded = true;
    return texSubImage2D.apply(this, args);
  };
  gl.drawArrays = function (...args) {
    drawArrays.apply(this, args);
    if (load.tileUploaded && load.result.firstDrawMs === undefined) {
      const { result, onDrawn } = load;
      result.firstDrawMs = since();
      requestAnimationFrame(() => {
        // The next frame starts once the one with the first columns has been handed over.
        result.firstFrameMs = since();
        onDrawn();
      });
    }
  };

  const { info } = console;
  console.info = function (...args) {
    info.apply(this, args);
    if (!String(args[0]).startsWith('spectrolite timings')) return;
    load.result.doneMs = since();
    Object.assign(load.result, { timings: JSON.parse(args[1]) });
    load.onDone(load.result);
  };

  const { play } = HTMLMediaElement.prototype;
  HTMLMediaElement.prototype.play = function () {
    this.volume = 0;
    return play.call(this);
  };

  addEventListener('DOMContentLoaded', () => {
    new MutationObserver(() => {
      const text = byId('message').textContent;
      if (text.startsWith("Can't")) load.onError(new Error(text));
    }).observe(byId('message'), { childList: true });
  });

  function wheel(init) {
    const plot = byId('plot');
    const box = plot.getBoundingClientRect();
    plot.dispatchEvent(
      new WheelEvent('wheel', {
        bubbles: true,
        cancelable: true,
        clientX: box.left + box.width / 2,
        clientY: box.top + box.height / 2,
        ...init,
      }),
    );
  }

  /** Zooms from the whole file, `minutes` long, to about 30 seconds. */
  function zoomIn(minutes) {
    byId('fit').click();
    // The app limits one event to a delta of 40, a factor of e^0.4.
    let left = Math.log(minutes * 2) * 100;
    for (; left > 0; left -= 40) wheel({ ctrlKey: true, deltaY: -Math.min(left, 40) });
  }

  /** Calls `step` with the milliseconds since the last frame, and returns every frame interval. */
  async function record(running, step) {
    const intervals = [];
    const began = await nextFrame();
    let last = began;
    while (running(last - began)) {
      const now = await nextFrame();
      intervals.push(now - last);
      step?.(now - last, now - began);
      last = now;
    }
    return intervals;
  }

  // Input is scaled by time, so every browser covers the same ground whatever its frame rate.
  // The direction flips every two seconds.
  const direction = (elapsed) => (Math.floor(elapsed / 2000) % 2 ? -1 : 1);
  const steps = {
    pan: (ms, elapsed) => wheel({ deltaX: 1.2 * ms * direction(elapsed) }),
    zoom: (ms, elapsed) => wheel({ ctrlKey: true, deltaY: 0.2 * ms * direction(elapsed) }),
    playback: undefined,
  };

  window.__perf = {
    /** Call before picking a file. */
    newLoad,
    finished: () => load.finished,

    environment: () => ({
      userAgent: navigator.userAgent,
      visibility: document.visibilityState,
      focused: document.hasFocus(),
      pixelRatio: devicePixelRatio,
      canvas: [byId('canvas').width, byId('canvas').height],
      crossOriginIsolated,
    }),

    /** Frame intervals with nothing to draw, which shows the browser's own frame rate. */
    idle: () => record((elapsed) => elapsed < 1000),

    async motion(name, log, ms) {
      document.querySelector(`input[name=scale][value=${log ? 'log' : 'linear'}]`).click();
      zoomIn((await load.finished).timings.minutes);
      await sleep(500);
      return record((elapsed) => elapsed < ms, steps[name]);
    },

    /** Pans from the first columns until the load finishes. */
    async panWhileLoading() {
      let done = false;
      load.finished.finally(() => (done = true)).catch(() => {});
      await load.drawn;
      // The length isn't final yet, so zoom by a fixed amount.
      zoomIn(60);
      const intervals = await record(() => !done, steps.pan);
      return { intervals, ...(await load.finished) };
    },
  };
})();
