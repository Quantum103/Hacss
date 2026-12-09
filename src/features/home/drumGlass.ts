import { mountGlass } from '../../prototypes/vektor/glass'

const drumRim = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform sampler2D scene;
uniform vec2 size;
uniform float phase;
varying vec2 uv;

float roundedEdge(vec2 p, vec2 halfSize) {
  const float radius = 0.20;
  vec2 q = abs(p) - halfSize + radius;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - radius;
}

vec4 sampleScene(vec2 p) {
  return texture2D(scene, vec2(p.x, 1.0 - p.y));
}

void main() {
  vec2 sides = min(uv, 1.0 - uv);
  if (sides.x > 0.24 && sides.y > 0.24) discard;
  float sideLight = pow(max(1.0 - sides.x / 0.13, 0.0), 2.15);
  float railLight = pow(max(1.0 - min(uv.y / 0.10, (1.0 - uv.y) / 0.21), 0.0), 2.15);
  float lightMask = 1.0 - (1.0 - sideLight) * (1.0 - railLight);

  vec2 aspect = size / min(size.x, size.y);
  vec2 p = (uv - 0.5) * aspect;
  vec2 halfSize = 0.5 * aspect;
  float edge = roundedEdge(p, halfSize);
  float width = mix(0.155, 0.205, smoothstep(0.64, 1.0, uv.y));
  float depth = clamp(1.0 + edge / width, 0.0, 1.0);
  if (depth <= 0.0 && lightMask <= 0.0) discard;

  // The lens samples inward along its rounded normal, separating the RGB rays.
  vec2 normal = vec2(
    roundedEdge(p + vec2(0.003, 0.0), halfSize),
    roundedEdge(p + vec2(0.0, 0.003), halfSize)
  ) - edge;
  normal /= max(length(normal), 0.001);
  vec2 refraction = normal * (depth * depth * width * 0.48) / aspect;
  vec4 red = sampleScene(uv - refraction * 1.12);
  vec4 green = sampleScene(uv - refraction);
  vec4 blue = sampleScene(uv - refraction * 0.88);
  float coverage = max(red.a, max(green.a, blue.a));
  vec3 bentPoster = vec3(red.r, green.g, blue.b);
  float lensAlpha = 0.64 * pow(depth, 1.55) * coverage;

  float angle = atan(uv.y - 0.5, uv.x - 0.5);
  vec3 light = vec3(
    sin(2.0 * angle + 0.47 * phase + 1.8) + 0.44 * sin(3.0 * angle - 0.26 * phase),
    sin(2.0 * angle - 0.32 * phase + 0.9) + 0.40 * sin(angle + 0.23 * phase),
    sin(angle + 0.26 * phase + 0.3) + 0.46 * sin(3.0 * angle + 0.42 * phase + 0.8)
  );
  light = smoothstep(0.20, 0.92, 0.5 + 0.35 * light);
  light.g *= 1.0 - 0.62 * light.r;
  light = mix(vec3(0.36, 0.32, 0.57), light, 0.60);
  float edgeAlpha = 0.47 * lightMask;
  float alpha = edgeAlpha + lensAlpha * (1.0 - edgeAlpha);
  vec3 color = (light * edgeAlpha + bentPoster * lensAlpha * (1.0 - edgeAlpha)) / max(alpha, 0.001);
  gl_FragColor = vec4(color, alpha);
}
`

export function mountDrumGlass(stage: HTMLElement, canvas: HTMLCanvasElement) {
  return mountGlass(stage, canvas, {
    fragmentSource: drumRim,
    cardSelector: '[data-drum-optic]:not([data-visible="false"])',
    reach: 0.24,
    maxPixels: 650_000,
    ambientInterval: 42,
  })
}
