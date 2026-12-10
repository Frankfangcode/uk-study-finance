/* 吉祥物「小財」的 3D 版：用 WebGL 光線步進畫出來，不載入任何 3D 套件。不支援 WebGL 時回傳 null，畫面改用 xiaocai.webp。 */
(function (root) {
  "use strict";
  var fragmentSource = `
precision highp float;
uniform vec2 uSize;
uniform vec2 uTurn;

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
vec2 scene(vec3 p) {
  vec3 ear = vec3(abs(p.x) - .44, p.y - .39, p.z + .10);
  ear.xy = spin(.22) * ear.xy;
  float baseEar = oval(ear, vec3(.178, .20, .157));
  float tipEar = oval(ear - vec3(0.0, .16, 0.0), vec3(.095, .111, .098));
  float ears = merge(baseEar, tipEar, .10);
  float head = oval(p - vec3(0.0, -.015, .07), vec3(.64, .45, .47));
  head = merge(head, oval(p - vec3(0.0, -.19, .30), vec3(.43, .24, .31)), .14);
  head = merge(head, ears, .12);
  float chest = oval(p - vec3(0.0, -.45, -.1), vec3(.47, .36, .35));
  float paws = min(oval(p - vec3(-.23, -.64, .18), vec3(.18, .146, .23)),
                   oval(p - vec3(.23, -.64, .18), vec3(.18, .146, .23)));
  vec3 curl = p - vec3(-.57, -.33, -.25);
  float coil = length(vec2(length(curl.xy) - .195, curl.z)) - .091;
  coil = max(coil, -curl.y - .13);
  float tail = merge(coil, strand(p, vec3(-.29, -.54, -.26), vec3(-.61, -.46, -.25), .094), .084);
  float body = merge(merge(head, chest, .16), merge(paws, tail, .055), .082);
  vec2 hit = vec2(body, 1.0);

  vec3 hat = p - vec3(.03, .49, -.15);
  hat.xy = spin(.20) * hat.xy;
  vec3 board = hat - vec3(0.0, .09, 0.0);
  board.xz = spin(.60) * board.xz;
  float cap = min(box(board, vec3(.255, .026, .255), .022),
                  oval(hat, vec3(.235, .113, .211)));
  if (cap < hit.x) hit = vec2(cap, 2.0);
  float tassel = min(strand(hat, vec3(.01, .132, .06), vec3(.25, .105, .17), .014),
                     strand(hat, vec3(.25, .105, .17), vec3(.30, -.07, .17), .015));
  tassel = min(tassel, oval(hat - vec3(.30, -.08, .17), vec3(.034, .054, .031)));
  if (tassel < hit.x) hit = vec2(tassel, 3.0);

  vec3 coin = p - vec3(.70, -.43, .25);
  coin.xz = spin(-.50) * coin.xz;
  coin.xy = spin(-.24) * coin.xy;
  float disk = max(length(coin.xy) - .184, abs(coin.z) - .030) - .012;
  if (disk < hit.x) hit = vec2(disk, 3.0);
  return hit;
}
float face(vec3 p) {
  vec2 leftEye = spin(-.23) * (p.xy - vec2(-.25, .022));
  vec2 rightEye = spin(.23) * (p.xy - vec2(.25, .022));
  float eyes = min(length(leftEye / vec2(.058, .054)), length(rightEye / vec2(.058, .054)));
  float nose = length((p.xy - vec2(0.0, -.125)) / vec2(.073, .041));
  vec2 mouth = vec2(abs(p.x) - .046, p.y + .177);
  float smile = length(vec2(mouth.x, mouth.y - 4.0 * mouth.x * mouth.x));
  float marks = max(1.0 - smoothstep(.82, 1.08, min(eyes, nose)),
                    1.0 - smoothstep(.012, .021, smile));
  return step(.29, p.z) * marks;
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
  float diffuse = max(dot(normal, light), 0.0);
  float rim = pow(1.0 - max(dot(normal, -ray), 0.0), 2.4);
  float gloss = pow(max(dot(normal, normalize(light - ray)), 0.0), 29.0);
  float occlusion = clamp(scene(p + .13 * normal).x / .10, .48, 1.0);
  vec3 color = mix(vec3(.057, .135, .266), vec3(.30, .53, .79), diffuse);
  if (hit.y == 1.0) {
    vec2 cheek = vec2(abs(p.x), p.y) - vec2(.23, -.215);
    float muzzle = (1.0 - smoothstep(.79, 1.0, length(cheek / vec2(.37, .215)))) * step(.21, p.z);
    float brows = (1.0 - smoothstep(.71, 1.0, length((vec2(abs(p.x), p.y) - vec2(.26, .13)) / vec2(.085, .039)))) * step(.31, p.z);
    float chestPatch = (1.0 - smoothstep(.73, 1.0, length((p.xy - vec2(0.0, -.49)) / vec2(.30, .20)))) * smoothstep(.04, .23, p.z);
    float earLining = (1.0 - smoothstep(.63, 1.0, length((vec2(abs(p.x), p.y) - vec2(.46, .48)) / vec2(.103, .137)))) * step(-.02, p.z);
    vec3 cream = mix(vec3(.50, .47, .43), vec3(.98, .92, .80), diffuse);
    color = mix(color, cream, max(max(muzzle, brows), chestPatch) * .89);
    color = mix(color, vec3(.58, .52, .55), earLining * .68);
    color = mix(color, vec3(.013, .026, .057), face(p));
  } else if (hit.y == 2.0) {
    color *= .62;
  } else {
    color = mix(vec3(.44, .19, .046), vec3(.99, .75, .32), diffuse);
  }
  color *= occlusion;
  color += (rim * .18 + gloss * .24) * vec3(.66, .83, 1.0);
  gl_FragColor = vec4(color, 1.0);
}
`;

  function mountBuddy3D(figure) {
  const canvas = document.createElement("canvas");
  canvas.className = "buddy-canvas";
  canvas.width = canvas.height = 228;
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
  const turn = gl.getUniformLocation(program, "uTurn");
  gl.uniform2f(gl.getUniformLocation(program, "uSize"), canvas.width, canvas.height);

  let frame = 0;
  let targetX = 0, targetY = 0;
  let yaw = 0, pitch = 0;
  function draw() {
    frame = 0;
    yaw += (targetX - yaw) * .24;
    pitch += (targetY - pitch) * .24;
    gl.uniform2f(turn, yaw - .16, pitch + .10);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (Math.abs(yaw - targetX) + Math.abs(pitch - targetY) > .004) {
      frame = requestAnimationFrame(draw);
    }
  }

  canvas.addEventListener("webglcontextlost", () => {
    cancelAnimationFrame(frame);
    canvas.remove();
    figure.classList.remove("has-3d");
  }, { once: true });
  draw();
  figure.append(canvas);
  figure.classList.add("has-3d");

  return (x, y) => {
    if (!canvas.isConnected) return;
    targetX = x;
    targetY = y;
    if (!frame) frame = requestAnimationFrame(draw);
  };
}
  root.mountBuddy3D = mountBuddy3D;
})(typeof globalThis !== "undefined" ? globalThis : this);
