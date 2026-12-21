import { colormapTexels, type ColormapName } from './colormaps';
import type { FrequencyScale } from './frequency';
import type { BlockMessage, Layout } from './protocol';
import type { View } from './view';

export interface Style {
  colormap: ColormapName;
  gainDb: number;
  rangeDb: number;
  frequency: FrequencyScale;
}

const VERTEX = `#version 300 es
uniform vec2 uClipX;
uniform vec2 uTexX;
out float vTexX;
void main() {
  float right = float(gl_VertexID & 1);
  float top = float(gl_VertexID >> 1);
  vTexX = mix(uTexX.x, uTexX.y, right);
  gl_Position = vec4(mix(uClipX.x, uClipX.y, right), top * 2.0 - 1.0, 0.0, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
uniform highp sampler2D uTile;
uniform sampler2D uColormap;
uniform float uHeight;      // plot height in pixels
uniform float uPixelTexX;   // width of one pixel in texture coordinates
uniform float uBins;
uniform float uStoredDb;    // decibels covered by a stored byte
uniform float uGainDb;
uniform float uRangeDb;
uniform bool uLog;
uniform vec2 uHz;           // lowest and highest frequency shown
in float vTexX;
out vec4 color;

float binAt(float y) {
  float hz = uLog ? uHz.x * pow(uHz.y / uHz.x, y) : mix(uHz.x, uHz.y, y);
  return hz / uHz.y * (uBins - 1.0);
}

void main() {
  // On the log scale one pixel can cover several bins, so average over its height and width.
  float low = binAt((gl_FragCoord.y - 0.5) / uHeight);
  float high = binAt((gl_FragCoord.y + 0.5) / uHeight);
  float value = 0.0;
  for (int i = 0; i < 4; i++) {
    float v = (mix(low, high, (float(i) + 0.5) / 4.0) + 0.5) / uBins;
    value += texture(uTile, vec2(vTexX - 0.25 * uPixelTexX, v)).r;
    value += texture(uTile, vec2(vTexX + 0.25 * uPixelTexX, v)).r;
  }
  float db = (value / 8.0 - 1.0) * uStoredDb;
  float level = clamp((db + uGainDb + uRangeDb) / uRangeDb, 0.0, 1.0);
  color = texture(uColormap, vec2((level * 255.0 + 0.5) / 256.0, 0.5));
}`;

const UNIFORMS = [
  'uClipX', 'uTexX', 'uTile', 'uColormap', 'uHeight', 'uPixelTexX', 'uBins', 'uStoredDb',
  'uGainDb', 'uRangeDb', 'uLog', 'uHz',
] as const;

/** Draws tiles of dB values. A view change only changes uniforms. */
export class Renderer {
  private readonly gl: WebGL2RenderingContext;
  private readonly uniforms: Record<(typeof UNIFORMS)[number], WebGLUniformLocation | null>;
  private readonly colormap: WebGLTexture;
  private colormapName: ColormapName | undefined;
  private layout: Layout | undefined;
  /** Tiles by level, then by position. */
  private tiles: WebGLTexture[][] = [];

  /** Throws if WebGL2 is not available. */
  constructor(readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false });
    if (!gl) throw new Error('This browser has no WebGL2, which the spectrogram needs.');
    this.gl = gl;
    const program = buildProgram(gl);
    gl.useProgram(program);
    this.uniforms = Object.fromEntries(
      UNIFORMS.map((name) => [name, gl.getUniformLocation(program, name)]),
    ) as typeof this.uniforms;
    gl.uniform1i(this.uniforms.uTile, 0);
    gl.uniform1i(this.uniforms.uColormap, 1);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    // Every draw uses the same attribute-free quad.
    gl.bindVertexArray(gl.createVertexArray());
    gl.activeTexture(gl.TEXTURE1);
    this.colormap = createTexture(gl, gl.RGBA8, 256, 1);
    gl.activeTexture(gl.TEXTURE0);
  }

  /** Frees the previous file's tiles. */
  reset(layout?: Layout): void {
    for (const tile of this.tiles.flat()) this.gl.deleteTexture(tile);
    this.layout = layout;
    this.tiles = Array.from({ length: layout?.levels ?? 0 }, () => []);
    const maxSize = this.gl.getParameter(this.gl.MAX_TEXTURE_SIZE) as number;
    if (layout && maxSize < layout.tileWidth) {
      throw new Error(`This GPU only supports textures up to ${maxSize} pixels wide.`);
    }
  }

  addBlock({ level, start, width, data }: BlockMessage): void {
    const { gl, layout } = this;
    const tiles = this.tiles[level];
    if (!layout || !tiles) return;
    const index = Math.floor(start / layout.tileWidth);
    // Blocks arrive in order, so a missing tile is always the next one.
    if (tiles[index]) gl.bindTexture(gl.TEXTURE_2D, tiles[index]);
    else tiles[index] = createTexture(gl, gl.R8, layout.tileWidth, layout.bins);
    const x = start % layout.tileWidth;
    gl.texSubImage2D(gl.TEXTURE_2D, 0, x, 0, width, layout.bins, gl.RED, gl.UNSIGNED_BYTE, data);
  }

  draw(view: View, style: Style): void {
    const { gl, uniforms, canvas, layout } = this;
    gl.viewport(0, 0, canvas.width, canvas.height);
    if (style.colormap !== this.colormapName) this.setColormap(style.colormap);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (!layout) return;

    gl.uniform1f(uniforms.uHeight, canvas.height);
    gl.uniform1f(uniforms.uBins, layout.bins);
    gl.uniform1f(uniforms.uStoredDb, layout.rangeDb);
    gl.uniform1f(uniforms.uGainDb, style.gainDb);
    gl.uniform1f(uniforms.uRangeDb, style.rangeDb);
    gl.uniform1i(uniforms.uLog, style.frequency.log ? 1 : 0);
    gl.uniform2f(uniforms.uHz, style.frequency.minHz, style.frequency.maxHz);

    // The finest level with at most two texels per pixel, which is what the shader can average.
    const perPixel = view.span / canvas.width;
    let level = 0;
    while (level < layout.levels - 1 && perPixel / layout.levelFactor ** level > 2) level += 1;
    const scale = layout.levelFactor ** level;
    gl.uniform1f(uniforms.uPixelTexX, perPixel / scale / layout.tileWidth);

    // Texel edges of this level. Texel 0 starts half a column before column 0's centre.
    const first = Math.max((view.start + 0.5) / scale, 0);
    const last = Math.min(view.start + view.span + 0.5, view.total + 0.5) / scale;
    const clipX = (texel: number) => view.toX(texel * scale - 0.5) * 2 - 1;
    const tiles = this.tiles[level] ?? [];
    for (let i = Math.floor(first / layout.tileWidth); i * layout.tileWidth < last; i++) {
      const tile = tiles[i];
      if (!tile) break;
      const origin = i * layout.tileWidth;
      const from = Math.max(first, origin);
      const to = Math.min(last, origin + layout.tileWidth);
      gl.uniform2f(uniforms.uClipX, clipX(from), clipX(to));
      gl.uniform2f(
        uniforms.uTexX,
        (from - origin) / layout.tileWidth,
        (to - origin) / layout.tileWidth,
      );
      gl.bindTexture(gl.TEXTURE_2D, tile);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
  }

  private setColormap(name: ColormapName): void {
    const { gl } = this;
    const texels = colormapTexels(name);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.colormap);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, 1, gl.RGBA, gl.UNSIGNED_BYTE, texels);
    gl.activeTexture(gl.TEXTURE0);
    gl.clearColor(texels[0]! / 255, texels[1]! / 255, texels[2]! / 255, 1);
    this.colormapName = name;
  }
}

/** Creates a texture and leaves it bound to the active unit. */
function createTexture(
  gl: WebGL2RenderingContext,
  format: GLenum,
  width: number,
  height: number,
): WebGLTexture {
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texStorage2D(gl.TEXTURE_2D, 1, format, width, height);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return texture;
}

function buildProgram(gl: WebGL2RenderingContext): WebGLProgram {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) {
      throw new Error(`Shader failed to compile: ${gl.getShaderInfoLog(shader)}`);
    }
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
    throw new Error(`Shader program failed to link: ${gl.getProgramInfoLog(program)}`);
  }
  return program;
}
