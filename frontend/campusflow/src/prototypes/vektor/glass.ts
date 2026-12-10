const vertexSource = `
attribute vec2 point;
uniform vec4 rect;
varying vec2 uv;

void main() {
  uv = point;
  vec2 position = rect.xy + point * rect.zw;
  gl_Position = vec4(position.x * 2.0 - 1.0, 1.0 - position.y * 2.0, 0.0, 1.0);
}
`

const posterSource = `
precision mediump float;
uniform sampler2D poster;
uniform vec2 crop;
uniform vec2 size;
uniform float opacity;
varying vec2 uv;

void main() {
  vec2 corner = max(abs(uv - 0.5) * size - size * 0.5 + 9.0, 0.0);
  if (length(corner) > 9.0) discard;
  vec3 photo = texture2D(poster, 0.5 + (uv - 0.5) * crop).rgb;
  float shade = 0.99 - 0.46 * smoothstep(0.65, 1.0, uv.y);
  gl_FragColor = vec4(photo * shade, opacity);
}
`

const rimSource = `
precision mediump float;
uniform sampler2D scene;
uniform vec2 size;
uniform float phase;
varying vec2 uv;

float edge(vec2 p) {
  float radius = min(23.0, size.y * 0.06);
  vec2 q = abs(p - 0.5 * size) - 0.5 * size + radius;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - radius;
}

vec4 sampleScene(vec2 p) {
  return texture2D(scene, vec2(p.x, 1.0 - p.y));
}

void main() {
  vec2 p = uv * size;
  float distanceToEdge = edge(p);
  float rim = min(58.0, size.y * 0.16);
  float depth = clamp(1.0 + distanceToEdge / rim, 0.0, 1.0);
  if (depth <= 0.0) discard;

  vec2 normal = normalize(vec2(edge(p + vec2(1.0, 0.0)), edge(p + vec2(0.0, 1.0))) - distanceToEdge);
  vec2 offset = normal * (depth * depth * rim * 0.34) / size;
  vec4 red = sampleScene(uv - offset * 1.12);
  vec4 green = sampleScene(uv - offset);
  vec4 blue = sampleScene(uv - offset * 0.88);
  float coverage = max(red.a, max(green.a, blue.a));

  float angle = atan(uv.y - 0.5, uv.x - 0.5);
  vec3 light = 0.5 + 0.5 * sin(vec3(2.0, 2.0, 3.0) * angle + vec3(1.1, 3.7, 0.2) + phase);
  light = mix(vec3(0.64, 0.59, 0.95), light, 0.56);
  float glint = pow(depth, 4.0);
  float alpha = min(0.73, 0.40 * depth * coverage + 0.53 * glint);
  vec3 color = mix(light, vec3(red.r, green.g, blue.b), coverage * (1.0 - 0.47 * glint));
  gl_FragColor = vec4(color, alpha);
}
`

function makeProgram(gl: WebGLRenderingContext, fragmentSource: string) {
  const program = gl.createProgram()!
  const shaders = [[gl.VERTEX_SHADER, vertexSource], [gl.FRAGMENT_SHADER, fragmentSource]] as const
  for (const [type, source] of shaders) {
    const shader = gl.createShader(type)!
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
    gl.deleteShader(shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program)
    return null
  }

  return {
    program,
    point: gl.getAttribLocation(program, 'point'),
    rect: gl.getUniformLocation(program, 'rect'),
    size: gl.getUniformLocation(program, 'size'),
  }
}

type GlassOptions = {
  fragmentSource: string
  cardSelector: string
  reach: number
  maxPixels: number
  ambientInterval: number
}

export function mountGlass(stage: HTMLElement, canvas: HTMLCanvasElement, options?: GlassOptions) {
  let release = startRenderer(stage, canvas, options)

  function onLost(event: Event) {
    event.preventDefault()
    release?.()
    release = undefined
  }

  function onRestored() {
    release = startRenderer(stage, canvas, options)
  }

  canvas.addEventListener('webglcontextlost', onLost)
  canvas.addEventListener('webglcontextrestored', onRestored)
  return () => {
    canvas.removeEventListener('webglcontextlost', onLost)
    canvas.removeEventListener('webglcontextrestored', onRestored)
    release?.()
  }
}

function startRenderer(stage: HTMLElement, canvas: HTMLCanvasElement, options: GlassOptions | undefined) {
  const context = canvas.getContext('webgl', { alpha: true, antialias: false, premultipliedAlpha: false })
  if (!context) return
  const gl = context
  const poster = makeProgram(gl, posterSource)
  const rim = makeProgram(gl, options?.fragmentSource ?? rimSource)
  if (!poster || !rim) {
    if (poster) gl.deleteProgram(poster.program)
    if (rim) gl.deleteProgram(rim.program)
    return
  }

  const points = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, points)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW)
  const frame = gl.createFramebuffer()
  const scene = newTexture()
  const textures = new Map<string, WebGLTexture>()
  const crop = gl.getUniformLocation(poster.program, 'crop')
  const opacity = gl.getUniformLocation(poster.program, 'opacity')
  const phase = gl.getUniformLocation(rim.program, 'phase')
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
  let targetWidth = 0
  let targetHeight = 0
  let viewportWidth = 0
  let viewportHeight = 0
  let geometryDirty = true
  let inView = true
  let end = 0
  let request = 0
  let timer = 0
  let seconds = 0
  let lastFrame = 0
  let selectedIndex = 0

  function newTexture() {
    const texture = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    return texture
  }

  function bindProgram(data: NonNullable<ReturnType<typeof makeProgram>>) {
    gl.useProgram(data.program)
    gl.enableVertexAttribArray(data.point)
    gl.vertexAttribPointer(data.point, 2, gl.FLOAT, false, 0, 0)
  }

  function drawScene() {
    const bounds = canvas.getBoundingClientRect()
    viewportWidth = bounds.width
    viewportHeight = bounds.height
    if (!viewportWidth || !viewportHeight) return

    // Soft refractions can render below DPR without affecting the DOM posters.
    const pixelCount = viewportWidth * viewportHeight
    const scale = options && pixelCount > options.maxPixels ? Math.sqrt(options.maxPixels / pixelCount) : 1
    const width = Math.max(1, Math.round(viewportWidth * scale))
    const height = Math.max(1, Math.round(viewportHeight * scale))
    if (targetWidth !== width || targetHeight !== height) {
      targetWidth = width
      targetHeight = height
      canvas.width = width
      canvas.height = height
      gl.bindTexture(gl.TEXTURE_2D, scene)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
      gl.bindFramebuffer(gl.FRAMEBUFFER, frame)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, scene, 0)
    }

    gl.viewport(0, 0, width, height)
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    bindProgram(poster!)

    const cards = [...stage.querySelectorAll<HTMLElement>(options?.cardSelector ?? '[data-visible="true"]')]
      .sort((a, b) => Math.abs(Number(b.dataset.offset)) - Math.abs(Number(a.dataset.offset)))
    selectedIndex = Number(cards.at(-1)?.dataset.index ?? 0)
    const edgeReach = options ? Math.min(viewportWidth, viewportHeight) * options.reach : 60
    for (const card of cards) {
      const image = card instanceof HTMLImageElement ? card : card.querySelector('img')
      if (!image?.complete || !image.naturalWidth) continue
      const rect = image.getBoundingClientRect()
      if (!rect.width || !rect.height || rect.right <= bounds.left || rect.left >= bounds.right
        || rect.bottom <= bounds.top || rect.top >= bounds.bottom) continue
      if (rect.left >= bounds.left + edgeReach && rect.right <= bounds.right - edgeReach
        && rect.top >= bounds.top + edgeReach && rect.bottom <= bounds.bottom - edgeReach) continue
      const source = image.currentSrc || image.src
      let texture = textures.get(source)
      if (!texture) {
        texture = newTexture()
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image)
        textures.set(source, texture)
      }

      const aspect = (image.clientWidth / image.clientHeight) / (image.naturalWidth / image.naturalHeight)
      gl.bindTexture(gl.TEXTURE_2D, texture)
      gl.uniform4f(poster!.rect, (rect.left - bounds.left) / bounds.width, (rect.top - bounds.top) / bounds.height,
        rect.width / bounds.width, rect.height / bounds.height)
      gl.uniform2f(poster!.size, rect.width, rect.height)
      gl.uniform2f(crop, Math.min(1, aspect), Math.min(1, 1 / aspect))
      gl.uniform1f(opacity, card.dataset.offset === '0' ? 1 : 0.9)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    }
  }

  function draw(now: number) {
    request = 0
    if (gl.isContextLost() || document.hidden || !inView) return
    if (geometryDirty || now < end) drawScene()
    geometryDirty = false
    if (!viewportWidth || !viewportHeight) return

    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.clear(gl.COLOR_BUFFER_BIT)
    bindProgram(rim!)
    gl.bindTexture(gl.TEXTURE_2D, scene)
    gl.uniform4f(rim!.rect, 0, 0, 1, 1)
    gl.uniform2f(rim!.size, viewportWidth, viewportHeight)
    if (options && !reducedMotion.matches && lastFrame) {
      // The drum's frequencies are integer multiples of 0.01 radians per second.
      seconds = (seconds + Math.min(now - lastFrame, 100) / 1000) % (200 * Math.PI)
    }
    lastFrame = now
    gl.uniform1f(phase, options ? seconds : 0.45 + selectedIndex * 0.33)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    if (!canvas.dataset.glassReady) canvas.dataset.glassReady = 'true'

    if (now < end) request = requestAnimationFrame(draw)
    else if (options && !reducedMotion.matches) timer = window.setTimeout(schedule, options.ambientInterval)
  }

  function schedule() {
    window.clearTimeout(timer)
    if (!request && !document.hidden && inView) request = requestAnimationFrame(draw)
  }

  function refresh() {
    geometryDirty = true
    schedule()
  }

  function pause() {
    window.clearTimeout(timer)
    cancelAnimationFrame(request)
    request = 0
    lastFrame = 0
  }

  function onVisibilityChange() {
    if (document.hidden || !inView) pause()
    else refresh()
  }

  function onMotionChange() {
    if (reducedMotion.matches) {
      end = 0
      seconds = 0
    }
    lastFrame = 0
    refresh()
  }

  const mutations = new MutationObserver(() => {
    const canAnimate = !reducedMotion.matches && !stage.dataset.instant
    end = performance.now() + (canAnimate ? (options ? 82 : 310) : 0)
    refresh()
  })
  const resize = new ResizeObserver(refresh)
  resize.observe(stage)
  const visibility = new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting
    onVisibilityChange()
  })
  visibility.observe(stage)
  mutations.observe(stage, {
    attributes: true,
    childList: Boolean(options),
    subtree: true,
    attributeFilter: ['style', 'data-offset', 'data-visible', 'src'],
  })
  stage.addEventListener('load', refresh, true)
  document.addEventListener('visibilitychange', onVisibilityChange)
  reducedMotion.addEventListener('change', onMotionChange)
  schedule()

  return () => {
    pause()
    delete canvas.dataset.glassReady
    mutations.disconnect()
    resize.disconnect()
    visibility.disconnect()
    stage.removeEventListener('load', refresh, true)
    document.removeEventListener('visibilitychange', onVisibilityChange)
    reducedMotion.removeEventListener('change', onMotionChange)
    gl.deleteFramebuffer(frame)
    gl.deleteTexture(scene)
    textures.forEach((texture) => gl.deleteTexture(texture))
    gl.deleteBuffer(points)
    gl.deleteProgram(poster.program)
    gl.deleteProgram(rim.program)
  }
}
