/**
 * Minimal WebGL2 renderer for the 3D board: lit solid meshes with an optional
 * outline, and translucent meshes drawn afterwards in the order given.
 *
 * Meshes use the layout written by scripts/build-models.js. Outlines are the same
 * mesh drawn slightly enlarged with only its far side visible, which keeps black
 * and white pieces distinct from any background.
 */

const VERTEX_SHADER = `#version 300 es
layout(location = 0) in vec3 position;
layout(location = 1) in vec3 normal;
layout(location = 2) in vec3 outlineNormal;
uniform mat4 camera;
uniform mat4 model;
uniform float positionScale;
uniform vec2 outlineSize;
out vec3 surfaceNormal;
out vec3 worldPosition;
void main() {
  vec4 world = model * vec4(position * positionScale, 1.0);
  gl_Position = camera * world;
  if (outlineSize.x > 0.0) {
    vec2 direction = (camera * model * vec4(outlineNormal, 0.0)).xy / outlineSize;
    gl_Position.xy += normalize(direction + 1e-6) * outlineSize * gl_Position.w;
  }
  surfaceNormal = mat3(model) * normal;
  worldPosition = world.xyz;
}`;

const FRAGMENT_SHADER = `#version 300 es
precision mediump float;
in vec3 surfaceNormal;
in vec3 worldPosition;
uniform vec4 color;
uniform vec3 eye;
uniform vec3 light;
uniform float lighting;
out vec4 result;
void main() {
  vec3 n = normalize(surfaceNormal);
  vec3 view = normalize(eye - worldPosition);
  float diffuse = max(dot(n, light), 0.0);
  float ambient = 0.52 + 0.14 * n.z;
  float shine = pow(max(dot(n, normalize(light + view)), 0.0), 28.0) * 0.38;
  vec3 lit = color.rgb * (ambient + 0.55 * diffuse) + shine;
  result = vec4(mix(color.rgb, lit, lighting), color.a);
}`;

const UNIFORMS = ['camera', 'model', 'positionScale', 'outlineSize', 'color', 'eye', 'light', 'lighting'];

/** Parses a .mesh file into the arrays createMesh() expects. */
export function parseMesh(buffer) {
  const header = new DataView(buffer);
  if (header.getUint32(0) !== 0x524d5348) throw new Error('Not a mesh file');
  const vertexCount = header.getUint32(4, true);
  const indexCount = header.getUint32(8, true);
  return {
    vertices: new Uint8Array(buffer, 16, vertexCount * 16),
    indices: new Uint16Array(buffer, 16 + vertexCount * 16, indexCount),
    scale: header.getFloat32(12, true),
  };
}

/** Packs plain [x, y, z] positions and normals into the same layout. */
export function packMesh(positions, normals, outlineNormals, indices) {
  const scale = Math.max(...positions.flat().map(Math.abs)) / 32000;
  const data = new DataView(new ArrayBuffer(positions.length * 16));
  positions.forEach((position, i) => {
    for (let axis = 0; axis < 3; axis++) {
      data.setInt16(i * 16 + axis * 2, Math.round(position[axis] / scale), true);
      data.setInt8(i * 16 + 8 + axis, Math.round(normals[i][axis] * 127));
      data.setInt8(i * 16 + 12 + axis, Math.round(outlineNormals[i][axis] * 127));
    }
  });
  return { vertices: new Uint8Array(data.buffer), indices: Uint16Array.from(indices), scale };
}

export class Renderer {
  #gl;
  #uniforms = {};

  constructor(canvas) {
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: true, powerPreference: 'low-power' });
    if (!gl) throw new Error('WebGL2 is not available');
    this.#gl = gl;

    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX_SHADER], [gl.FRAGMENT_SHADER, FRAGMENT_SHADER]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) {
        throw new Error(gl.getShaderInfoLog(shader));
      }
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    gl.useProgram(program);
    for (const name of UNIFORMS) this.#uniforms[name] = gl.getUniformLocation(program, name);

    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  createMesh({ vertices, indices, scale }) {
    const gl = this.#gl;
    const array = gl.createVertexArray();
    gl.bindVertexArray(array);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.SHORT, false, 16, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.BYTE, true, 16, 8);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 3, gl.BYTE, true, 16, 12);
    gl.bindVertexArray(null);
    return { array, count: indices.length, scale };
  }

  /**
   * Draws one frame. Items are { mesh, model, color: [r, g, b, a], lit, outline },
   * where outline is null or { color, width } with the width in device pixels.
   */
  render({ camera, eye, light, solid, translucent }) {
    const gl = this.#gl;
    const { width, height } = gl.canvas;
    const set = this.#uniforms;
    gl.viewport(0, 0, width, height);
    gl.depthMask(true);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniformMatrix4fv(set.camera, false, camera);
    gl.uniform3fv(set.eye, eye);
    gl.uniform3fv(set.light, light);

    gl.disable(gl.BLEND);
    for (const item of solid) {
      this.#draw(item);
      if (item.outline) {
        const pixels = item.outline.width * 2;
        gl.cullFace(gl.FRONT);
        gl.uniform2f(set.outlineSize, pixels / width, pixels / height);
        this.#draw({ ...item, color: item.outline.color, lit: false });
        gl.uniform2f(set.outlineSize, 0, 0);
        gl.cullFace(gl.BACK);
      }
    }
    gl.enable(gl.BLEND);
    gl.depthMask(false);
    for (const item of translucent) this.#draw(item);
    gl.bindVertexArray(null);
  }

  #draw({ mesh, model, color, lit = true }) {
    const gl = this.#gl;
    gl.uniformMatrix4fv(this.#uniforms.model, false, model);
    gl.uniform1f(this.#uniforms.positionScale, mesh.scale);
    gl.uniform4fv(this.#uniforms.color, color);
    gl.uniform1f(this.#uniforms.lighting, lit ? 1 : 0);
    gl.bindVertexArray(mesh.array);
    gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_SHORT, 0);
  }
}
