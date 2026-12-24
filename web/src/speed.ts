/**
 * Medians for a 60-minute MP3 on the Mac, from performance/results/mac/README.md: WebGPU from the
 * `backends` table and the others from the `panel` table. Milliseconds per minute of audio.
 */
const RESULTS = [
  { browser: 'Chrome', javascript: 42.7, scalar: 26.9, simd: 14.8, webgpu: 7.5 },
  { browser: 'Safari', javascript: 29.0, scalar: 27.6, simd: 15.0, webgpu: 8.1 },
];
/** All bars share one scale. */
const LONGEST = Math.max(...RESULTS.flatMap(({ javascript, scalar }) => [javascript, scalar]));

export const BETA = '<span class="beta">beta</span>';

function row(label: string, ms: number, times?: number): string {
  const gain = times ? `<b>${times.toFixed(1)}× as fast</b>` : '';
  return `<tr>
    <th scope="row">${label}</th>
    <td><span class="bar" style="width: ${((ms / LONGEST) * 100).toFixed(1)}%"></span></td>
    <td>${ms.toFixed(1)} ms</td>
    <td>${gain}</td>
  </tr>`;
}

/**
 * The button that opens the measured speeds, and the dialog that shows them. The heading gets
 * the focus, because the browser would otherwise scroll down to the first link.
 */
export function addSpeedDialog(before: HTMLElement): void {
  before.insertAdjacentHTML(
    'beforebegin',
    `<button id="speed-open" type="button" aria-haspopup="dialog">How fast?</button>
    <dialog id="speed" aria-labelledby="speed-title">
      <h2 id="speed-title" tabindex="-1" autofocus>How fast is it?</h2>
      <p>
        Your browser computes the spectrogram in WebAssembly (wasm). SIMD lets it work on several
        numbers at once. The WebGPU beta uses the graphics chip instead. To see what each one gains,
        we compared them with the same steps in plain JavaScript.
      </p>
      <p class="caption">
        Time to compute one minute of audio, and the speed compared with JavaScript. Shorter bars are
        faster. The wasm here has every later improvement, so without SIMD it is faster than the first version
        in <a href="how-it-was-built/" target="_blank" rel="noopener">How it was built</a>.
      </p>
      ${RESULTS.map(
        ({ browser, javascript, scalar, simd, webgpu }) => `<table>
          <caption>${browser} on a Mac</caption>
          <tbody>
            ${row('JavaScript', javascript)}
            ${row('wasm, no SIMD', scalar)}
            ${row('wasm SIMD', simd, javascript / simd)}
            ${row(`WebGPU ${BETA}`, webgpu, javascript / webgpu)}
          </tbody>
        </table>`,
      ).join('')}
      <p>
        <b>Whole files gain less,</b> because reading the MP3 takes time too. In Chrome, an
        hour of audio takes 3.4 s with wasm without SIMD, 2.1 s with wasm SIMD and 1.6 s with WebGPU.
      </p>
      <p>
        <b>On phones,</b> these versions haven't been measured yet.
      </p>
      <p class="caption">
        Measured in December 2026 on an Apple M5 Pro with an hour of test audio. Other devices
        will differ. <a href="https://github.com/yyy200/spectrolite/blob/master/performance/README.md"
          target="_blank" rel="noopener">All results</a>
      </p>
      <p>
        <a href="how-it-was-built/" target="_blank" rel="noopener">How it was built</a> shows what
        each step gained.
      </p>
      <form method="dialog"><button>Close</button></form>
    </dialog>`,
  );
  const dialog = document.getElementById('speed') as HTMLDialogElement;
  document.getElementById('speed-open')!.addEventListener('click', () => dialog.showModal());
  // A click on the backdrop is outside the dialog, but still has it as its target.
  dialog.addEventListener('click', (event) => {
    const { left, right, top, bottom } = dialog.getBoundingClientRect();
    const { clientX: x, clientY: y, detail } = event;
    // `detail` is 0 when a key pressed a button.
    if (detail && (x < left || x > right || y < top || y > bottom)) dialog.close();
  });
}
