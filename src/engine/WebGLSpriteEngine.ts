export const LOGICAL_WIDTH = 240;
export const LOGICAL_HEIGHT = 320;
export const ATLAS_SIZE = 512;
export const TILE_SIZE = 24;
export const ATLAS_COLS = 16;

const MAX_SPRITES = 2048;
const FLOATS_PER_VERTEX = 9; // x, y, u, v, r, g, b, a, flash
const VERTICES_PER_SPRITE = 4;
const INDICES_PER_SPRITE = 6;

const VERTEX_SHADER_SOURCE = `
  attribute vec2 a_position;
  attribute vec2 a_texCoord;
  attribute vec4 a_color;
  attribute float a_flash;

  uniform vec2 u_resolution;

  varying vec2 v_texCoord;
  varying vec4 v_color;
  varying float v_flash;

  void main() {
    vec2 zeroToOne = a_position / u_resolution;
    vec2 zeroToTwo = zeroToOne * 2.0;
    vec2 clipSpace = zeroToTwo - 1.0;
    gl_Position = vec4(clipSpace * vec2(1.0, -1.0), 0.0, 1.0);
    v_texCoord = a_texCoord;
    v_color = a_color;
    v_flash = a_flash;
  }
`;

const FRAGMENT_SHADER_SOURCE = `
  precision mediump float;

  uniform sampler2D u_texture;

  varying vec2 v_texCoord;
  varying vec4 v_color;
  varying float v_flash;

  void main() {
    vec4 texColor = texture2D(u_texture, v_texCoord);
    if (texColor.a < 0.01) {
      discard;
    }
    vec3 tinted = texColor.rgb * v_color.rgb;
    vec3 finalRgb = mix(tinted, vec3(1.0, 1.0, 1.0), v_flash);
    gl_FragColor = vec4(finalRgb, texColor.a * v_color.a);
  }
`;

export interface DrawSpriteOptions {
  r?: number;
  g?: number;
  b?: number;
  a?: number;
  flash?: number;
  flipX?: boolean;
  flipY?: boolean;
}

export class WebGLSpriteEngine {
  private gl: WebGLRenderingContext;
  private program: WebGLProgram;
  private vertexBuffer: WebGLBuffer;
  private indexBuffer: WebGLBuffer;
  private texture: WebGLTexture;

  private vertices: Float32Array;
  private spriteCount = 0;

  private solidWhiteTileId = 255;

  constructor(canvas: HTMLCanvasElement, atlasCanvas: HTMLCanvasElement, solidWhiteTileId = 255) {
    this.solidWhiteTileId = solidWhiteTileId;
    canvas.width = LOGICAL_WIDTH;
    canvas.height = LOGICAL_HEIGHT;

    const gl = canvas.getContext('webgl', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
      powerPreference: 'high-performance',
    });

    if (!gl) {
      throw new Error('WebGL context could not be initialized.');
    }
    this.gl = gl;

    const vertexShader = this.compileShader(gl.VERTEX_SHADER, VERTEX_SHADER_SOURCE);
    const fragmentShader = this.compileShader(gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SOURCE);
    const program = gl.createProgram();
    if (!program) {
      throw new Error('Failed to create WebGL program.');
    }
    gl.attachShader(program, vertexShader);
    gl.attachShader(program, fragmentShader);
    gl.linkProgram(program);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(program);
      gl.deleteProgram(program);
      throw new Error(`WebGL program link failed: ${log}`);
    }
    gl.deleteShader(vertexShader);
    gl.deleteShader(fragmentShader);

    this.program = program;
    gl.useProgram(program);

    const resolutionLoc = gl.getUniformLocation(program, 'u_resolution');
    gl.uniform2f(resolutionLoc, LOGICAL_WIDTH, LOGICAL_HEIGHT);

    const textureLoc = gl.getUniformLocation(program, 'u_texture');
    gl.uniform1i(textureLoc, 0);

    // Pre-allocate vertex and static index buffers
    this.vertices = new Float32Array(MAX_SPRITES * VERTICES_PER_SPRITE * FLOATS_PER_VERTEX);
    const indices = new Uint16Array(MAX_SPRITES * INDICES_PER_SPRITE);
    for (let i = 0; i < MAX_SPRITES; i++) {
      const vOffset = i * 4;
      const iOffset = i * 6;
      indices[iOffset + 0] = vOffset + 0;
      indices[iOffset + 1] = vOffset + 1;
      indices[iOffset + 2] = vOffset + 2;
      indices[iOffset + 3] = vOffset + 2;
      indices[iOffset + 4] = vOffset + 1;
      indices[iOffset + 5] = vOffset + 3;
    }

    const vbo = gl.createBuffer();
    const ibo = gl.createBuffer();
    if (!vbo || !ibo) {
      throw new Error('Failed to allocate WebGL buffers.');
    }
    this.vertexBuffer = vbo;
    this.indexBuffer = ibo;

    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, this.vertices.byteLength, gl.DYNAMIC_DRAW);

    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);

    // Setup vertex attributes
    const stride = FLOATS_PER_VERTEX * 4;
    const posLoc = gl.getAttribLocation(program, 'a_position');
    const texLoc = gl.getAttribLocation(program, 'a_texCoord');
    const colorLoc = gl.getAttribLocation(program, 'a_color');
    const flashLoc = gl.getAttribLocation(program, 'a_flash');

    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, stride, 0);

    gl.enableVertexAttribArray(texLoc);
    gl.vertexAttribPointer(texLoc, 2, gl.FLOAT, false, stride, 2 * 4);

    gl.enableVertexAttribArray(colorLoc);
    gl.vertexAttribPointer(colorLoc, 4, gl.FLOAT, false, stride, 4 * 4);

    gl.enableVertexAttribArray(flashLoc);
    gl.vertexAttribPointer(flashLoc, 1, gl.FLOAT, false, stride, 8 * 4);

    // Upload pixel-art atlas with NEAREST filtering
    const texture = gl.createTexture();
    if (!texture) {
      throw new Error('Failed to create WebGL texture.');
    }
    this.texture = texture;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlasCanvas);

    // Enable alpha blending
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.viewport(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);
  }

  private compileShader(type: number, source: string): WebGLShader {
    const gl = this.gl;
    const shader = gl.createShader(type);
    if (!shader) {
      throw new Error('Failed to allocate shader.');
    }
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader);
      gl.deleteShader(shader);
      throw new Error(`Shader compilation failed: ${log}`);
    }
    return shader;
  }

  public updateAtlasTexture(atlasCanvas: HTMLCanvasElement): void {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlasCanvas);
  }

  public beginFrame(clearR = 0.02, clearG = 0.03, clearB = 0.07): void {
    const gl = this.gl;
    gl.clearColor(clearR, clearG, clearB, 1.0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    this.spriteCount = 0;
  }

  public drawSprite(
    tileId: number,
    x: number,
    y: number,
    w = TILE_SIZE,
    h = TILE_SIZE,
    opts: DrawSpriteOptions = {}
  ): void {
    if (this.spriteCount >= MAX_SPRITES) {
      this.flush();
    }

    const col = tileId % ATLAS_COLS;
    const row = Math.floor(tileId / ATLAS_COLS);

    // Tiny inset prevents texture bleeding on non-integer coordinates
    const eps = 0.05 / ATLAS_SIZE;
    const u0Raw = (col * TILE_SIZE) / ATLAS_SIZE + eps;
    const v0Raw = (row * TILE_SIZE) / ATLAS_SIZE + eps;
    const u1Raw = ((col + 1) * TILE_SIZE) / ATLAS_SIZE - eps;
    const v1Raw = ((row + 1) * TILE_SIZE) / ATLAS_SIZE - eps;

    const u0 = opts.flipX ? u1Raw : u0Raw;
    const u1 = opts.flipX ? u0Raw : u1Raw;
    const v0 = opts.flipY ? v1Raw : v0Raw;
    const v1 = opts.flipY ? v0Raw : v1Raw;

    this.pushQuad(
      x,
      y,
      w,
      h,
      u0,
      v0,
      u1,
      v1,
      opts.r ?? 1,
      opts.g ?? 1,
      opts.b ?? 1,
      opts.a ?? 1,
      opts.flash ?? 0
    );
  }

  public drawSubAtlas(
    px: number,
    py: number,
    pw: number,
    ph: number,
    x: number,
    y: number,
    w: number,
    h: number,
    opts: DrawSpriteOptions = {}
  ): void {
    if (this.spriteCount >= MAX_SPRITES) {
      this.flush();
    }

    const eps = 0.05 / ATLAS_SIZE;
    const u0 = px / ATLAS_SIZE + eps;
    const v0 = py / ATLAS_SIZE + eps;
    const u1 = (px + pw) / ATLAS_SIZE - eps;
    const v1 = (py + ph) / ATLAS_SIZE - eps;

    this.pushQuad(
      x,
      y,
      w,
      h,
      u0,
      v0,
      u1,
      v1,
      opts.r ?? 1,
      opts.g ?? 1,
      opts.b ?? 1,
      opts.a ?? 1,
      opts.flash ?? 0
    );
  }

  public drawRect(
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
    g: number,
    b: number,
    a = 1
  ): void {
    this.drawSprite(this.solidWhiteTileId, x, y, w, h, { r, g, b, a });
  }

  private pushQuad(
    x: number,
    y: number,
    w: number,
    h: number,
    u0: number,
    v0: number,
    u1: number,
    v1: number,
    r: number,
    g: number,
    b: number,
    a: number,
    flash: number
  ): void {
    const idx = this.spriteCount * VERTICES_PER_SPRITE * FLOATS_PER_VERTEX;
    const v = this.vertices;

    // Pixel-snap coordinates for sharp arcade rendering
    const x0 = Math.round(x);
    const y0 = Math.round(y);
    const x1 = x0 + Math.round(w);
    const y1 = y0 + Math.round(h);

    // Top-left
    v[idx + 0] = x0;
    v[idx + 1] = y0;
    v[idx + 2] = u0;
    v[idx + 3] = v0;
    v[idx + 4] = r;
    v[idx + 5] = g;
    v[idx + 6] = b;
    v[idx + 7] = a;
    v[idx + 8] = flash;

    // Top-right
    v[idx + 9] = x1;
    v[idx + 10] = y0;
    v[idx + 11] = u1;
    v[idx + 12] = v0;
    v[idx + 13] = r;
    v[idx + 14] = g;
    v[idx + 15] = b;
    v[idx + 16] = a;
    v[idx + 17] = flash;

    // Bottom-left
    v[idx + 18] = x0;
    v[idx + 19] = y1;
    v[idx + 20] = u0;
    v[idx + 21] = v1;
    v[idx + 22] = r;
    v[idx + 23] = g;
    v[idx + 24] = b;
    v[idx + 25] = a;
    v[idx + 26] = flash;

    // Bottom-right
    v[idx + 27] = x1;
    v[idx + 28] = y1;
    v[idx + 29] = u1;
    v[idx + 30] = v1;
    v[idx + 31] = r;
    v[idx + 32] = g;
    v[idx + 33] = b;
    v[idx + 34] = a;
    v[idx + 35] = flash;

    this.spriteCount++;
  }

  public flush(): void {
    if (this.spriteCount === 0) return;

    const gl = this.gl;
    const floatCount = this.spriteCount * VERTICES_PER_SPRITE * FLOATS_PER_VERTEX;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vertexBuffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.vertices.subarray(0, floatCount));
    gl.drawElements(gl.TRIANGLES, this.spriteCount * INDICES_PER_SPRITE, gl.UNSIGNED_SHORT, 0);
    this.spriteCount = 0;
  }

  public endFrame(): void {
    this.flush();
  }

  public destroy(): void {
    const gl = this.gl;
    gl.deleteBuffer(this.vertexBuffer);
    gl.deleteBuffer(this.indexBuffer);
    gl.deleteTexture(this.texture);
    gl.deleteProgram(this.program);
  }
}
