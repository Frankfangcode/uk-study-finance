/* 吉祥物「小財」的 3D 版：用 WebGL 光線步進畫出來，不載入任何 3D 套件。不支援 WebGL 時回傳 null，畫面改用 xiaocai.webp。 */
(function (root) {
  "use strict";
  var fragmentSource = `
precision highp float;
uniform vec2 uSize;
uniform vec2 uTurn;
uniform vec3 uExpression;

mat2 spin(float a) {
  float c = cos(a), s = sin(a);
  return mat2(c, s, -s, c);
}
float oval(vec3 p, vec3 radii) {
  return (length(p / radii) - 1.0) * min(min(radii.x, radii.y), radii.z);
}
float merge(float a, float b, float radius) {
  float h = max(radius - abs(a - b), 0.0) / radius;
  return min(a, b) - h * h * radius * 0.25;
}
float box(vec3 p, vec3 size, float bevel) {
  vec3 q = abs(p) - size;
  return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0) - bevel;
}
float strand(vec3 p, vec3 a, vec3 b, float radius) {
  vec3 axis = b - a;
  return length(p - a - axis * clamp(dot(p - a, axis) / dot(axis, axis), 0.0, 1.0)) - radius;
}
vec3 coinSpace(vec3 p) {
  vec3 coin = p - vec3(.64, -.49, .34);
  coin.xz = spin(-.50) * coin.xz;
  coin.xy = spin(-.24) * coin.xy;
  return coin;
}
vec2 scene(vec3 p) {
  vec3 ear = vec3(abs(p.x) - .44, p.y - .39, p.z + .10);
  ear.xy = spin(.22) * ear.xy;
  float baseEar = oval(ear, vec3(.178, .20, .157));
  float tipEar = oval(ear - vec3(0.0, .16, 0.0), vec3(.095, .111, .098));
  float ears = merge(baseEar, tipEar, .10);
  float head = oval(p - vec3(0.0, -.015, .07), vec3(.60, .47, .47));
  head = merge(head, oval(p - vec3(0.0, -.18, .29), vec3(.38, .23, .27)), .14);
  head = merge(head, ears, .12);
  float chest = oval(p - vec3(0.0, -.45, -.1), vec3(.47, .36, .35));
  float paws = min(oval(p - vec3(-.23, -.64, .18), vec3(.18, .146, .23)),
                   oval(p - vec3(.23, -.64, .18), vec3(.18, .146, .23)));
  vec3 tailPoint = p - vec3(-.29, -.54, -.26);
  tailPoint.xz = spin(uExpression.y) * tailPoint.xz;
  tailPoint += vec3(-.29, -.54, -.26);
  vec3 curl = tailPoint - vec3(-.57, -.33, -.25);
  float coil = length(vec2(length(curl.xy) - .195, curl.z)) - .091;
  coil = max(coil, -curl.y - .13);
  float tail = merge(coil, strand(tailPoint, vec3(-.29, -.54, -.26), vec3(-.61, -.46, -.25), .094), .084);
  float body = merge(merge(head, chest, .16), merge(paws, tail, .055), .082);
  vec2 hit = vec2(body, 1.0);

  vec3 hat = p - vec3(.03, .49, -.15);
  hat.xy = spin(.20) * hat.xy;
  vec3 board = hat - vec3(0.0, .09, 0.0);
  board.xz = spin(.60) * board.xz;
  float cap = min(box(board, vec3(.232, .022, .232), .022),
                  oval(hat, vec3(.221, .105, .199)));
  if (cap < hit.x) hit = vec2(cap, 2.0);
  float tassel = min(strand(hat, vec3(.01, .132, .06), vec3(.25, .105, .17), .014),
                     strand(hat, vec3(.25, .105, .17), vec3(.30, -.07, .17), .015));
  tassel = min(tassel, oval(hat - vec3(.30, -.08, .17), vec3(.034, .054, .031)));
  if (tassel < hit.x) hit = vec2(tassel, 3.0);

  vec3 coin = coinSpace(p);
  float disk = max(length(coin.xy) - .155, abs(coin.z) - .030) - .012;
  if (disk < hit.x) hit = vec2(disk, 4.0);
  return hit;
}
vec3 face(vec3 p, vec3 color, vec3 ink) {
  if (p.z < .29) return color;
  vec2 eye = spin(.14) * vec2(abs(p.x) - .224, p.y - .020);
  float lid = length(eye / vec2(.067, mix(.008, .057, uExpression.x))) + .22 * abs(eye.x) / .067;
  float eyes = 1.0 - smoothstep(.89, 1.05, lid);
  vec2 glint = p.xy - vec2(p.x < 0.0 ? -.244 : .204, .036);
  float catchlight = (1.0 - smoothstep(.006, .013, length(glint))) * eyes * uExpression.x;

  vec2 snout = p.xy - vec2(0.0, -.099);
  float noseWidth = mix(.043, .071, smoothstep(-.031, .024, snout.y));
  float nose = 1.0 - smoothstep(.87, 1.08, length(snout / vec2(noseWidth, .044)));
  vec3 mouth = vec3(abs(p.x), p.y, 0.0);
  float lip = min(strand(mouth, vec3(0.0, -.169, 0.0), vec3(.043, -.196, 0.0), .008),
                  strand(mouth, vec3(.043, -.196, 0.0), vec3(.085, -.188, 0.0), .008));
  lip = min(lip, strand(mouth, vec3(0.0, -.132, 0.0), vec3(0.0, -.169, 0.0), .008));
  float mouthMask = 1.0 - smoothstep(-.003, .007, lip);
  vec2 openMouth = p.xy - vec2(0.0, -.192);
  float opening = 1.0 - smoothstep(.87, 1.03, length(openMouth / vec2(.085, .024 + .045 * uExpression.z)));
  float talking = smoothstep(.05, .32, uExpression.z);
  color = mix(color, ink, max(max(eyes, nose), mix(mouthMask, opening, talking)));
  float tongue = 1.0 - smoothstep(.80, 1.05, length((openMouth + vec2(0.0, .028)) / vec2(.054, .027)));
  color = mix(color, vec3(.90, .46, .42), tongue * opening * talking);
  return mix(color, vec3(1.0, .96, .87), catchlight);
}
void main() {
  vec2 uv = (2.0 * gl_FragCoord.xy - uSize) / uSize.y;
  vec3 ray = normalize(vec3(uv, -2.72));
  vec3 origin = vec3(0.0, .02, 3.48);
  origin.yz = spin(uTurn.y) * origin.yz;
  ray.yz = spin(uTurn.y) * ray.yz;
  origin.xz = spin(uTurn.x) * origin.xz;
  ray.xz = spin(uTurn.x) * ray.xz;

  float depth = 1.8;
  vec2 hit;
  vec3 p;
  for (int i = 0; i < 72; ++i) {
    p = origin + ray * depth;
    hit = scene(p);
    if (hit.x < .002 || depth > 5.0) break;
    depth += hit.x;
  }
  if (depth > 5.0 || hit.x > .004) {
    gl_FragColor = vec4(0.0);
    return;
  }
  vec2 e = vec2(.003, 0.0);
  vec3 normal = normalize(vec3(scene(p + e.xyy).x - scene(p - e.xyy).x,
                               scene(p + e.yxy).x - scene(p - e.yxy).x,
                               scene(p + e.yyx).x - scene(p - e.yyx).x));
  vec3 light = normalize(vec3(-.55, .78, .62));
  float diffuse = dot(normal, light);
  float shade = .72 * smoothstep(-.56, .90, diffuse) + .28 * smoothstep(.25, .48, diffuse);
  vec3 ink = vec3(.12, .077, .057);
  vec3 color = mix(vec3(.65, .30, .13), vec3(.99, .66, .36), shade);
  if (hit.y == 1.0) {
    vec2 cheek = spin(-.22) * (vec2(abs(p.x), p.y) - vec2(.226, -.232));
    float cheekMask = 1.0 - smoothstep(.66, 1.10, length(cheek / vec2(.259, .141)));
    float chinMask = 1.0 - smoothstep(.61, 1.07, length((p.xy - vec2(0.0, -.237)) / vec2(.209, .126)));
    float muzzle = max(cheekMask, chinMask) * smoothstep(.23, .36, p.z);
    float chestPatch = (1.0 - smoothstep(.73, 1.0, length((p.xy - vec2(0.0, -.49)) / vec2(.30, .20)))) * smoothstep(.04, .23, p.z);
    float earLining = (1.0 - smoothstep(.63, 1.0, length((vec2(abs(p.x), p.y) - vec2(.46, .48)) / vec2(.103, .137)))) * step(-.02, p.z);
    vec3 cream = mix(vec3(.81, .63, .45), vec3(1.0, .953, .854), shade);
    // The paired cream markings above the eyes are distinct from the muzzle.
    vec2 brow = spin(.28) * vec2(abs(p.x) - .218, p.y - .145);
    float browMask = (1.0 - smoothstep(.78, 1.08, length(brow / vec2(.077, .033)))) * smoothstep(.30, .38, p.z);
    color = mix(color, cream, max(max(muzzle, browMask), chestPatch * .79));
    color = mix(color, vec3(.89, .55, .45), earLining * .71);
    color = face(p, color, ink);
  } else if (hit.y == 2.0) {
    color = mix(vec3(.26, .48, .70), vec3(.56, .78, 1.0), shade);
  } else {
    color = mix(vec3(.76, .44, .10), vec3(1.0, .824, .247), shade);
    if (hit.y == 4.0) {
      vec3 coin = coinSpace(p);
      float radius = length(coin.xy);
      float ring = 1.0 - smoothstep(.008, .015, abs(radius - .119));
      float stamp = 1.0 - smoothstep(.061, .076, abs(coin.x) + abs(coin.y));
      color = mix(color, ink, .7 * max(ring, stamp) * step(.035, abs(coin.z)));
    }
  }
  gl_FragColor = vec4(color, 1.0);
}
`;

  function mountBuddy3D(figure) {
  const canvas = document.createElement("canvas");
  canvas.className = "buddy-canvas";
  canvas.width = canvas.height = 288;
  const gl = canvas.getContext("webgl", { alpha: true, powerPreference: "low-power" });
  if (!gl) return null;

  const sources = [
    [gl.VERTEX_SHADER, "attribute vec2 aPoint; void main() { gl_Position = vec4(aPoint, 0.0, 1.0); }"],
    [gl.FRAGMENT_SHADER, fragmentSource],
  ];
  const program = gl.createProgram();
  for (const [type, source] of sources) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return null;
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const point = gl.getAttribLocation(program, "aPoint");
  gl.enableVertexAttribArray(point);
  gl.vertexAttribPointer(point, 2, gl.FLOAT, false, 0, 0);
  const camera = gl.getUniformLocation(program, "uTurn");
  const expression = gl.getUniformLocation(program, "uExpression");
  gl.uniform2f(gl.getUniformLocation(program, "uSize"), canvas.width, canvas.height);

  let frame = 0;
  let targetX = 0, targetY = 0;
  let yaw = 0, pitch = 0;
  let reactionStart = -1000, blinkStart = -1000;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  function draw(now) {
    frame = 0;
    const reactionTime = now - reactionStart;
    const blinkTime = now - blinkStart;
    const reacting = reactionTime < 820;
    const blinking = blinkTime < 145;
    const envelope = reacting ? Math.sin(Math.PI * reactionTime / 820) : 0;
    const wag = Math.sin(reactionTime / 43) * envelope * .72;
    const talk = Math.abs(Math.sin(reactionTime / 79)) * envelope;
    const eyelids = blinking ? 1 - Math.sin(Math.PI * blinkTime / 145) * .98 : 1;

    yaw += (targetX - yaw) * .24;
    pitch += (targetY - pitch) * .24;
    gl.uniform2f(camera, yaw - .16, pitch + .10 + envelope * .095);
    gl.uniform3f(expression, eyelids, wag, talk);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (reacting || blinking || Math.abs(yaw - targetX) + Math.abs(pitch - targetY) > .004) {
      frame = requestAnimationFrame(draw);
    }
  }
  function scheduleDraw() {
    if (!frame && canvas.isConnected) frame = requestAnimationFrame(draw);
  }

  const blinkTimer = setInterval(() => {
    if (reduced.matches || document.hidden || figure.closest("[hidden]")) return;
    blinkStart = performance.now();
    scheduleDraw();
  }, 4600);
  canvas.addEventListener("webglcontextlost", () => {
    cancelAnimationFrame(frame);
    clearInterval(blinkTimer);
    canvas.remove();
    figure.classList.remove("has-3d");
  }, { once: true });
  draw(performance.now());
  figure.append(canvas);
  figure.classList.add("has-3d");

  return {
    turn(x, y) {
      targetX = x;
      targetY = y;
      scheduleDraw();
    },
    react() {
      if (reduced.matches) return;
      reactionStart = blinkStart = performance.now();
      scheduleDraw();
    },
  };
}
  root.mountBuddy3D = mountBuddy3D;
})(typeof globalThis !== "undefined" ? globalThis : this);
