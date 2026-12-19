/*
 * 五隻 agent 動物的 3D 版：A 小柴（帶路）、B 貓頭鷹（選校）、C 松鼠（算錢）、D 信鴿（付款工具）、E 烏龜（合規審查）。
 * 和小柴同一套做法：WebGL 光線步進畫圓潤的形狀，同一盞光、同樣兩階柔和明暗（霧面公仔），不載入任何 3D 套件。
 * 動作照物理：起跳前先蹲、空中拉長、落地壓扁再回彈（體積守恆）；翅膀、尾巴會擺；會眨眼、轉頭、歪頭想事情。
 * 不支援 WebGL 時 mount() 回傳 null，畫面改用 assets/critters/<kind>.webp。
 */
(function (root) {
  "use strict";

  // ---------- 共用：形狀工具、身體變形、眼睛、光影 ----------
  var COMMON = `
precision highp float;
uniform vec2 uSize;
uniform vec2 uTurn;     // 鏡頭繞角色轉（x 左右、y 上下）
uniform vec4 uExpr;     // x 眼睛張開 0-1、y 翅膀或尾巴擺動、z 嘴巴張開、w 笑眼 0-1
uniform vec4 uPose;     // x 跳起高度、y 壓扁量（負值是拉長）、z 歪頭角度、w 身體前傾
const float FEET = -.86;
const vec3 INK = vec3(.12, .077, .057);

mat2 spin(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
float oval(vec3 p, vec3 r) { return (length(p / r) - 1.0) * min(min(r.x, r.y), r.z); }
float merge(float a, float b, float k) { float h = max(k - abs(a - b), 0.0) / k; return min(a, b) - h * h * k * .25; }
float carve(float a, float b, float k) { float h = clamp(.5 - .5 * (a + b) / k, 0.0, 1.0); return mix(a, -b, h) + k * h * (1.0 - h); }
float box(vec3 p, vec3 s, float bevel) { vec3 q = abs(p) - s; return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0) - bevel; }
float strand(vec3 p, vec3 a, vec3 b, float r) { vec3 ab = b - a; return length(p - a - ab * clamp(dot(p - a, ab) / dot(ab, ab), 0.0, 1.0)) - r; }
float tone(float shade, float lo, float hi) { return mix(lo, hi, shade); }
vec3 tone(vec3 dark, vec3 light, float shade) { return mix(dark, light, shade); }
float disc(vec2 q, vec2 r) { return 1.0 - smoothstep(.86, 1.06, length(q / r)); }

// 身體變形：跳、壓扁（以腳底為支點，體積守恆）、前傾。回傳變形後的座標與距離修正倍數。
vec4 bodySpace(vec3 p) {
  p.y -= uPose.x;
  float sy = 1.0 - uPose.y;
  float sxz = inversesqrt(max(sy, .2));
  p.yz -= vec2(FEET, 0.0);
  p.yz = spin(uPose.w) * p.yz;
  p.yz += vec2(FEET, 0.0);
  vec3 q = vec3(p.x / sxz, (p.y - FEET) / sy + FEET, p.z / sxz);
  return vec4(q, min(sy, sxz));
}
// 頭部繞脖子歪一邊（想事情時）
vec3 headSpace(vec3 p, vec3 pivot) {
  p -= pivot;
  p.xy = spin(uPose.z) * p.xy;
  return p + pivot;
}
// 眼睛：張開時是深色橢圓加反光點；笑眼時變成向上彎的弧線
vec2 eye(vec2 q, vec2 r, vec2 glintAt) {
  float open = clamp(uExpr.x, 0.0, 1.0);
  float lid = length(q / vec2(r.x, mix(r.y * .12, r.y, open)));
  float ink = 1.0 - smoothstep(.88, 1.05, lid);
  float glint = (1.0 - smoothstep(r.x * .16, r.x * .3, length(q - glintAt))) * ink * open;
  float arc = abs(length((q + vec2(0.0, r.y * .9)) / vec2(r.x * 1.05, r.y * 1.25)) - 1.0);
  float smile = (1.0 - smoothstep(.10, .20, arc)) * step(-r.y * .35, q.y);
  ink = mix(ink, smile, uExpr.w);
  return vec2(ink, glint * (1.0 - uExpr.w));
}
`;

  var MAIN = `
void main() {
  vec2 uv = (2.0 * gl_FragCoord.xy - uSize) / uSize.y;
  vec3 ray = normalize(vec3(uv, -2.72));
  vec3 origin = vec3(0.0, .12, 3.95);
  origin.yz = spin(uTurn.y) * origin.yz; ray.yz = spin(uTurn.y) * ray.yz;
  origin.xz = spin(uTurn.x) * origin.xz; ray.xz = spin(uTurn.x) * ray.xz;
  float depth = 2.2;
  vec2 hit; vec3 p;
  for (int i = 0; i < 90; ++i) {
    p = origin + ray * depth;
    hit = scene(p);
    if (hit.x < .0018 || depth > 6.0) break;
    depth += hit.x;
  }
  if (depth > 6.0 || hit.x > .004) { gl_FragColor = vec4(0.0); return; }
  vec2 e = vec2(.003, 0.0);
  vec3 n = normalize(vec3(scene(p + e.xyy).x - scene(p - e.xyy).x, scene(p + e.yxy).x - scene(p - e.yxy).x, scene(p + e.yyx).x - scene(p - e.yyx).x));
  vec3 light = normalize(vec3(-.55, .78, .62));
  float diffuse = dot(n, light);
  // 和小柴相同的兩階柔和明暗：大面積漸層＋一道柔和的亮面
  float shade = .72 * smoothstep(-.56, .90, diffuse) + .28 * smoothstep(.25, .48, diffuse);
  // 柔和的接觸陰影：凹處稍暗，讓公仔有塑形感
  float ao = clamp(scene(p + n * .06).x / .06, 0.0, 1.0);
  shade *= mix(.82, 1.0, ao);
  vec4 b = bodySpace(p);
  vec3 color = paint(hit.y, b.xyz, shade);
  gl_FragColor = vec4(color, 1.0);
}
`;

  // ---------- A 小柴：和 buddy-3d.js 的小柴同一個造型 ----------
  var SHIBA = `
const vec3 HEAD_PIVOT = vec3(0.0, -.28, .02);
vec3 coinSpace(vec3 p) { vec3 c = p - vec3(.64, -.49, .34); c.xz = spin(-.50) * c.xz; c.xy = spin(-.24) * c.xy; return c; }
vec2 scene(vec3 p0) {
  vec4 b = bodySpace(p0); vec3 p = b.xyz;
  vec3 h = headSpace(p, HEAD_PIVOT);
  vec3 ear = vec3(abs(h.x) - .44, h.y - .39, h.z + .10); ear.xy = spin(.22) * ear.xy;
  float ears = merge(oval(ear, vec3(.178, .20, .157)), oval(ear - vec3(0.0, .16, 0.0), vec3(.095, .111, .098)), .10);
  float head = oval(h - vec3(0.0, -.015, .07), vec3(.60, .47, .47));
  head = merge(head, oval(h - vec3(0.0, -.18, .29), vec3(.38, .23, .27)), .14);
  head = merge(head, ears, .12);
  float chest = oval(p - vec3(0.0, -.45, -.1), vec3(.47, .36, .35));
  float paws = min(oval(p - vec3(-.23, -.64, .18), vec3(.18, .146, .23)), oval(p - vec3(.23, -.64, .18), vec3(.18, .146, .23)));
  vec3 t = p - vec3(-.29, -.54, -.26); t.xz = spin(uExpr.y) * t.xz; t += vec3(-.29, -.54, -.26);
  vec3 curl = t - vec3(-.57, -.33, -.25);
  float coil = max(length(vec2(length(curl.xy) - .195, curl.z)) - .091, -curl.y - .13);
  float tail = merge(coil, strand(t, vec3(-.29, -.54, -.26), vec3(-.61, -.46, -.25), .094), .084);
  vec2 hit = vec2(merge(merge(head, chest, .16), merge(paws, tail, .055), .082), 1.0);
  vec3 hat = h - vec3(.03, .49, -.15); hat.xy = spin(.20) * hat.xy;
  vec3 board = hat - vec3(0.0, .09, 0.0); board.xz = spin(.60) * board.xz;
  float cap = min(box(board, vec3(.232, .022, .232), .022), oval(hat, vec3(.221, .105, .199)));
  if (cap < hit.x) hit = vec2(cap, 2.0);
  float tassel = min(strand(hat, vec3(.01, .132, .06), vec3(.25, .105, .17), .014), strand(hat, vec3(.25, .105, .17), vec3(.30, -.07, .17), .015));
  tassel = min(tassel, oval(hat - vec3(.30, -.08, .17), vec3(.034, .054, .031)));
  if (tassel < hit.x) hit = vec2(tassel, 3.0);
  vec3 coin = coinSpace(p);
  float disk = max(length(coin.xy) - .155, abs(coin.z) - .030) - .012;
  if (disk < hit.x) hit = vec2(disk, 4.0);
  return vec2(hit.x * b.w, hit.y);
}
vec3 paint(float id, vec3 p, float shade) {
  if (id == 1.0) {
    vec3 h = headSpace(p, HEAD_PIVOT);
    vec3 c = tone(vec3(.65, .30, .13), vec3(.99, .66, .36), shade);
    vec3 cream = tone(vec3(.81, .63, .45), vec3(1.0, .953, .854), shade);
    float front = smoothstep(.23, .36, h.z);
    float cheek = disc(spin(-.22) * (vec2(abs(h.x), h.y) - vec2(.226, -.232)), vec2(.259, .141));
    float chin = disc(h.xy - vec2(0.0, -.237), vec2(.209, .126));
    float chestPatch = disc(p.xy - vec2(0.0, -.49), vec2(.30, .20)) * smoothstep(.04, .23, p.z);
    float brow = disc(spin(.28) * vec2(abs(h.x) - .218, h.y - .145), vec2(.077, .033)) * smoothstep(.30, .38, h.z);
    c = mix(c, cream, max(max(max(cheek, chin) * front, brow), chestPatch * .79));
    float lining = disc(vec2(abs(h.x), h.y) - vec2(.46, .48), vec2(.103, .137)) * step(-.02, h.z);
    c = mix(c, vec3(.89, .55, .45), lining * .71);
    if (h.z > .29) {
      vec2 e = eye(spin(.14) * vec2(abs(h.x) - .224, h.y - .020), vec2(.067, .057), vec2(h.x < 0.0 ? -.02 : -.02, .016));
      vec2 sn = h.xy - vec2(0.0, -.099);
      float nose = disc(sn, vec2(mix(.043, .071, smoothstep(-.031, .024, sn.y)), .044));
      vec3 m = vec3(abs(h.x), h.y, 0.0);
      float lip = min(min(strand(m, vec3(0.0, -.169, 0.0), vec3(.043, -.196, 0.0), .008), strand(m, vec3(.043, -.196, 0.0), vec3(.085, -.188, 0.0), .008)), strand(m, vec3(0.0, -.132, 0.0), vec3(0.0, -.169, 0.0), .008));
      float mouthLine = 1.0 - smoothstep(-.003, .007, lip);
      vec2 om = h.xy - vec2(0.0, -.192);
      float opening = disc(om, vec2(.085, .024 + .045 * uExpr.z));
      float talking = smoothstep(.05, .32, uExpr.z);
      c = mix(c, INK, max(max(e.x, nose), mix(mouthLine, opening, talking)));
      c = mix(c, vec3(.90, .46, .42), disc(om + vec2(0.0, .028), vec2(.054, .027)) * opening * talking);
      c = mix(c, vec3(1.0, .96, .87), e.y);
    }
    return c;
  }
  if (id == 2.0) return tone(vec3(.26, .48, .70), vec3(.56, .78, 1.0), shade);
  vec3 gold = tone(vec3(.76, .44, .10), vec3(1.0, .824, .247), shade);
  if (id == 4.0) {
    vec3 coin = coinSpace(p);
    float ring = 1.0 - smoothstep(.008, .015, abs(length(coin.xy) - .119));
    float stamp = 1.0 - smoothstep(.061, .076, abs(coin.x) + abs(coin.y));
    gold = mix(gold, INK, .7 * max(ring, stamp) * step(.035, abs(coin.z)));
  }
  return gold;
}
`;

  // ---------- B 貓頭鷹：圓滾蛋形、大眼加圓框眼鏡（查學校資料） ----------
  var OWL = `
const vec3 HEAD_PIVOT = vec3(0.0, -.10, .0);
vec2 scene(vec3 p0) {
  vec4 b = bodySpace(p0); vec3 p = b.xyz;
  vec3 h = headSpace(p, HEAD_PIVOT);
  float head = oval(h - vec3(0.0, .20, .04), vec3(.56, .46, .47));
  vec3 tuft = vec3(abs(h.x) - .36, h.y - .58, h.z + .02); tuft.xy = spin(-.55) * tuft.xy;
  head = merge(head, oval(tuft, vec3(.10, .17, .08)), .09);
  float body = oval(p - vec3(0.0, -.38, -.02), vec3(.55, .50, .48));
  float owl = merge(head, body, .22);
  // 翅膀：以肩膀為支點向外拍
  vec3 w = vec3(abs(p.x), p.y, p.z) - vec3(.46, -.02, -.02);
  w.xy = spin(-(.12 + uExpr.y * .55)) * w.xy;
  float wing = oval(w - vec3(.07, -.30, 0.0), vec3(.13, .34, .30));
  owl = merge(owl, wing, .05);
  vec2 hit = vec2(owl, 1.0);
  vec3 bk = h - vec3(0.0, .10, .50); bk.yz = spin(.35) * bk.yz;
  float beak = oval(bk, vec3(.065, .085, .07));
  float feet = min(oval(p - vec3(-.17, -.86, .20), vec3(.12, .06, .11)), oval(p - vec3(.17, -.86, .20), vec3(.12, .06, .11)));
  float orange = min(beak, feet);
  if (orange < hit.x) hit = vec2(orange, 3.0);
  return vec2(hit.x * b.w, hit.y);
}
vec3 paint(float id, vec3 p, float shade) {
  if (id == 3.0) return tone(vec3(.80, .45, .12), vec3(1.0, .74, .32), shade);
  vec3 h = headSpace(p, HEAD_PIVOT);
  vec3 c = tone(vec3(.40, .29, .22), vec3(.80, .64, .49), shade);
  vec3 cream = tone(vec3(.80, .69, .56), vec3(1.0, .95, .86), shade);
  // 臉盤：兩個圓連成的心形淺色區
  vec2 f = vec2(abs(h.x), h.y);
  float facial = max(disc(f - vec2(.20, .21), vec2(.24, .23)), disc(h.xy - vec2(0.0, .08), vec2(.22, .16))) * smoothstep(.22, .34, h.z);
  // 肚子：淺色，上面有小小的 V 字羽毛紋
  float belly = disc(p.xy - vec2(0.0, -.45), vec2(.34, .33)) * smoothstep(.05, .25, p.z);
  vec2 cell = vec2(mod(p.x + .06, .12) - .06, mod(p.y, .10) - .05);
  float chevron = (1.0 - smoothstep(.006, .014, abs(abs(cell.x) * .7 + cell.y))) * step(abs(cell.x), .045) * belly * step(p.y, -.25);
  c = mix(c, cream, max(facial, belly * .85));
  c = mix(c, tone(vec3(.55, .40, .30), vec3(.78, .62, .48), shade), chevron * .8);
  if (h.z > .30) {
    vec2 q = f - vec2(.20, .22);
    float iris = disc(q, vec2(.118, .118));
    c = mix(c, tone(vec3(.85, .55, .10), vec3(1.0, .80, .30), shade), iris * (1.0 - uExpr.w));
    vec2 e = eye(q, vec2(.085, .09), vec2(-.025, .03));
    c = mix(c, INK, e.x);
    c = mix(c, vec3(1.0, .97, .90), e.y);
    // 圓框眼鏡與鼻樑
    float rim = 1.0 - smoothstep(.007, .014, abs(length(q) - .155));
    float bridge = (1.0 - smoothstep(.007, .014, abs(h.y - .26 - .02 * cos(h.x * 9.0)))) * step(abs(h.x), .06);
    c = mix(c, vec3(.18, .14, .12), max(rim, bridge) * .92);
    // 臉頰淡淡的紅暈
    c = mix(c, vec3(.96, .62, .55), disc(f - vec2(.33, .02), vec2(.07, .04)) * .45);
  }
  return c;
}
`;

  // ---------- C 松鼠：抱著橡果（存錢、算成本），大蓬尾巴 ----------
  var SQUIRREL = `
const vec3 HEAD_PIVOT = vec3(0.0, -.12, .05);
vec2 scene(vec3 p0) {
  vec4 b = bodySpace(p0); vec3 p = b.xyz;
  vec3 h = headSpace(p, HEAD_PIVOT);
  float head = oval(h - vec3(0.0, .17, .10), vec3(.50, .43, .41));
  head = merge(head, oval(vec3(abs(h.x), h.yz) - vec3(.22, .03, .27), vec3(.20, .16, .16)), .10);
  vec3 ear = vec3(abs(h.x) - .29, h.y - .56, h.z - .02); ear.xy = spin(.30) * ear.xy;
  head = merge(head, oval(ear, vec3(.11, .19, .075)), .07);
  float body = oval(p - vec3(0.0, -.47, .0), vec3(.38, .38, .33));
  float feet = min(oval(p - vec3(-.18, -.80, .14), vec3(.12, .07, .17)), oval(p - vec3(.18, -.80, .14), vec3(.12, .07, .17)));
  float arms = min(strand(p, vec3(-.25, -.30, .16), vec3(-.10, -.40, .36), .072), strand(p, vec3(.25, -.30, .16), vec3(.10, -.40, .36), .072));
  // 尾巴：從身後往上捲，擺動以尾巴根部為支點
  vec3 t = p - vec3(.10, -.62, -.30); t.xy = spin(uExpr.y * .35) * t.xy; t += vec3(.10, -.62, -.30);
  t.x -= .50 * smoothstep(-.75, .30, t.y); // 尾巴往身體一側彎，正面也看得到
  float tail = oval(t - vec3(0.0, -.50, -.40), vec3(.24, .22, .24));
  tail = merge(tail, oval(t - vec3(0.0, -.15, -.62), vec3(.27, .27, .24)), .14);
  tail = merge(tail, oval(t - vec3(0.0, .25, -.55), vec3(.32, .29, .28)), .14);
  tail = merge(tail, oval(t - vec3(0.0, .58, -.44), vec3(.25, .22, .23)), .14);
  tail = merge(tail, oval(t - vec3(0.0, .70, -.18), vec3(.17, .15, .16)), .12);
  float fur = merge(merge(head, body, .14), merge(feet, arms, .06), .06);
  fur = merge(fur, tail, .08);
  vec2 hit = vec2(fur, 1.0);
  float nut = oval(p - vec3(0.0, -.44, .45), vec3(.115, .135, .105));
  if (nut < hit.x) hit = vec2(nut, 4.0);
  float cap = oval(p - vec3(0.0, -.335, .45), vec3(.13, .065, .12));
  cap = min(cap, strand(p, vec3(0.0, -.30, .45), vec3(.02, -.23, .45), .018));
  if (cap < hit.x) hit = vec2(cap, 5.0);
  return vec2(hit.x * b.w, hit.y);
}
vec3 paint(float id, vec3 p, float shade) {
  if (id == 4.0) return tone(vec3(.62, .38, .14), vec3(.96, .72, .38), shade);
  if (id == 5.0) {
    vec3 cap = tone(vec3(.36, .22, .12), vec3(.62, .44, .26), shade);
    float hatch = (1.0 - smoothstep(.004, .010, abs(mod(p.x * 1.0 + p.z * .6, .04) - .02))) * .35;
    return mix(cap, vec3(.25, .15, .08), hatch);
  }
  vec3 h = headSpace(p, HEAD_PIVOT);
  vec3 c = tone(vec3(.44, .22, .12), vec3(.85, .52, .30), shade);
  vec3 cream = tone(vec3(.82, .66, .50), vec3(1.0, .94, .84), shade);
  float tailTip = smoothstep(.40, .80, p.y) * step(p.z, -.05) * step(.20, abs(p.x));
  float muzzle = disc(vec2(abs(h.x), h.y) - vec2(.14, -.02), vec2(.20, .14)) * smoothstep(.22, .34, h.z);
  float belly = disc(p.xy - vec2(0.0, -.50), vec2(.24, .28)) * smoothstep(.10, .26, p.z);
  float tailStripe = 0.0;
  c = mix(c, cream, max(max(muzzle, belly), tailTip * .55));
  c = mix(c, tone(vec3(.35, .17, .09), vec3(.66, .38, .21), shade), tailStripe);
  c = mix(c, vec3(.93, .58, .52), disc(vec2(abs(h.x), h.y) - vec2(.29, .52), vec2(.055, .10)) * step(.0, h.z) * .7);
  if (h.z > .28) {
    vec2 e = eye(vec2(abs(h.x) - .18, h.y - .21), vec2(.064, .072), vec2(-.019, .024));
    c = mix(c, INK, e.x);
    float nose = disc(h.xy - vec2(0.0, .075), vec2(.040, .028));
    c = mix(c, vec3(.55, .30, .28), nose);
    vec2 tooth = vec2(abs(h.x) - .016, h.y + .035);
    float teeth = (1.0 - smoothstep(.85, 1.05, length(tooth / vec2(.016, .026)))) * (1.0 - uExpr.w * .5);
    c = mix(c, vec3(1.0, .98, .94), teeth);
    c = mix(c, vec3(1.0, .97, .90), e.y);
    c = mix(c, vec3(.96, .58, .52), disc(vec2(abs(h.x), h.y) - vec2(.30, .06), vec2(.07, .04)) * .45);
  }
  return c;
}
`;

  // ---------- D 信鴿：背著信封（把錢送到英國） ----------
  var PIGEON = `
const vec3 HEAD_PIVOT = vec3(0.0, -.05, .08);
vec3 bagSpace(vec3 p) { vec3 q = p - vec3(.26, -.42, .40); q.xz = spin(-.35) * q.xz; q.xy = spin(-.12) * q.xy; return q; }
vec2 scene(vec3 p0) {
  vec4 b = bodySpace(p0); vec3 p = b.xyz;
  vec3 h = headSpace(p, HEAD_PIVOT);
  float head = oval(h - vec3(0.0, .28, .14), vec3(.38, .35, .34));
  float body = oval(p - vec3(0.0, -.36, -.02), vec3(.48, .46, .50));
  float bird = merge(head, body, .26);
  vec3 w = vec3(abs(p.x), p.y, p.z) - vec3(.40, -.12, -.05);
  w.xy = spin(-(.10 + uExpr.y * .60)) * w.xy;
  bird = merge(bird, oval(w - vec3(.06, -.24, -.04), vec3(.13, .30, .36)), .05);
  vec3 tl = p - vec3(0.0, -.50, -.50); tl.yz = spin(-.55) * tl.yz;
  bird = merge(bird, oval(tl, vec3(.20, .05, .22)), .08);
  vec2 hit = vec2(bird, 1.0);
  float beak = strand(h, vec3(0.0, .25, .40), vec3(0.0, .21, .52), .045);
  float feet = min(oval(p - vec3(-.16, -.85, .14), vec3(.10, .05, .12)), oval(p - vec3(.16, -.85, .14), vec3(.10, .05, .12)));
  float coral = min(beak, feet);
  if (coral < hit.x) hit = vec2(coral, 3.0);
  float envelope = box(bagSpace(p), vec3(.16, .11, .022), .02);
  if (envelope < hit.x) hit = vec2(envelope, 4.0);
  float strap = strand(p, vec3(-.14, -.06, .40), vec3(.20, -.34, .44), .02);
  if (strap < hit.x) hit = vec2(strap, 5.0);
  return vec2(hit.x * b.w, hit.y);
}
vec3 paint(float id, vec3 p, float shade) {
  if (id == 3.0) return tone(vec3(.78, .36, .32), vec3(1.0, .64, .58), shade);
  if (id == 5.0) return tone(vec3(.55, .32, .20), vec3(.82, .56, .38), shade);
  if (id == 4.0) {
    vec3 q = bagSpace(p);
    vec3 c = tone(vec3(.84, .74, .60), vec3(1.0, .97, .90), shade);
    float flap = 1.0 - smoothstep(.004, .010, abs(q.y - (.10 - abs(q.x) * .62)));
    c = mix(c, vec3(.68, .56, .44), flap * step(.0, q.z) * step(abs(q.x), .16));
    float seal = disc(q.xy - vec2(0.0, .0), vec2(.040, .040)) * step(.0, q.z);
    return mix(c, tone(vec3(.70, .18, .16), vec3(.94, .36, .30), shade), seal);
  }
  vec3 h = headSpace(p, HEAD_PIVOT);
  vec3 c = tone(vec3(.36, .42, .53), vec3(.80, .86, .94), shade);
  // 脖子的彩虹光澤（綠到紫），隨位置變化
  float neck = (1.0 - smoothstep(.06, .14, abs(p.y - .02))) * smoothstep(-.10, .20, p.z);
  vec3 sheen = mix(vec3(.30, .68, .60), vec3(.60, .45, .76), .5 + .5 * sin(p.x * 9.0 + p.y * 6.0));
  sheen = mix(vec3(.62, .72, .80), sheen, .55);
  c = mix(c, tone(sheen * .62, sheen, shade), neck * .5);
  // 翅膀上兩道深色橫紋
  float side = smoothstep(.30, .42, abs(p.x));
  float bars = (1.0 - smoothstep(.012, .022, abs(abs(p.y + .28) - .07))) * side;
  c = mix(c, tone(vec3(.22, .26, .34), vec3(.46, .52, .62), shade), bars * .8);
  c = mix(c, tone(vec3(.70, .74, .82), vec3(.95, .97, 1.0), shade), disc(p.xy - vec2(0.0, -.42), vec2(.26, .26)) * smoothstep(.10, .32, p.z) * .6);
  if (h.z > .24) {
    vec2 f = vec2(abs(h.x) - .165, h.y - .32);
    float ring = disc(f, vec2(.072, .074));
    c = mix(c, tone(vec3(.85, .45, .15), vec3(1.0, .66, .30), shade), ring * (1.0 - uExpr.w));
    vec2 e = eye(f, vec2(.05, .054), vec2(-.014, .018));
    c = mix(c, INK, e.x);
    c = mix(c, vec3(1.0, .97, .90), e.y);
    c = mix(c, vec3(1.0, .98, .96), disc(h.xy - vec2(0.0, .28), vec2(.045, .025)) * smoothstep(.36, .40, h.z));
    c = mix(c, vec3(.96, .62, .60), disc(vec2(abs(h.x), h.y) - vec2(.24, .18), vec2(.06, .035)) * .40);
  }
  return c;
}
`;

  // ---------- E 烏龜：脖子掛著打勾徽章（審查通過才放行） ----------
  var TURTLE = `
const vec3 HEAD_PIVOT = vec3(0.0, -.12, .36);
vec2 scene(vec3 p0) {
  vec4 b = bodySpace(p0); vec3 p = b.xyz;
  vec3 h = headSpace(p, HEAD_PIVOT);
  float shell = oval(p - vec3(0.0, -.34, -.12), vec3(.64, .44, .58));
  shell = max(shell, -(p.y + .56));
  float rim = oval(p - vec3(0.0, -.52, -.12), vec3(.70, .09, .63));
  vec2 hit = vec2(merge(shell, rim, .05), 2.0);
  float head = oval(h - vec3(0.0, .14, .44), vec3(.35, .33, .31));
  float neck = strand(p, vec3(0.0, -.38, .22), vec3(0.0, -.06, .42), .15);
  float legs = min(min(oval(p - vec3(-.44, -.68, .30), vec3(.15, .13, .16)), oval(p - vec3(.44, -.68, .30), vec3(.15, .13, .16))),
                   min(oval(p - vec3(-.42, -.70, -.46), vec3(.14, .12, .15)), oval(p - vec3(.42, -.70, -.46), vec3(.14, .12, .15))));
  vec3 tl = p - vec3(0.0, -.58, -.70); tl.xz = spin(uExpr.y * .5) * tl.xz;
  float tail = oval(tl, vec3(.06, .05, .12));
  float skin = merge(merge(head, neck, .10), min(legs, tail), .04);
  if (skin < hit.x) hit = vec2(skin, 1.0);
  vec3 bd = p - vec3(0.0, -.24, .52); bd.yz = spin(.25) * bd.yz;
  float badge = max(length(bd.xy) - .10, abs(bd.z) - .018) - .012;
  if (badge < hit.x) hit = vec2(badge, 4.0);
  float ribbon = min(strand(p, vec3(-.13, -.09, .45), vec3(-.03, -.17, .53), .016), strand(p, vec3(.13, -.09, .45), vec3(.03, -.17, .53), .016));
  if (ribbon < hit.x) hit = vec2(ribbon, 5.0);
  return vec2(hit.x * b.w, hit.y);
}
vec3 paint(float id, vec3 p, float shade) {
  if (id == 5.0) return tone(vec3(.20, .38, .62), vec3(.50, .72, .98), shade);
  if (id == 4.0) {
    vec3 bd = p - vec3(0.0, -.24, .52); bd.yz = spin(.25) * bd.yz;
    vec3 c = tone(vec3(.76, .44, .10), vec3(1.0, .824, .247), shade);
    vec3 m = vec3(bd.xy, 0.0);
    float check = min(strand(m, vec3(-.045, .0, 0.0), vec3(-.012, -.035, 0.0), .012), strand(m, vec3(-.012, -.035, 0.0), vec3(.05, .04, 0.0), .012));
    return mix(c, vec3(.16, .46, .30), (1.0 - smoothstep(-.002, .006, check)) * step(.02, bd.z));
  }
  if (id == 2.0) {
    vec3 c = tone(vec3(.52, .36, .16), vec3(.96, .76, .42), shade);
    if (p.y < -.48) return tone(vec3(.48, .32, .15), vec3(.86, .64, .36), shade);
    // 龜甲：以幾個固定中心點分格，格線比較深、格子中心比較亮
    vec3 d = normalize(p - vec3(0.0, -.50, -.12));
    vec3 cs[7];
    cs[0] = normalize(vec3(0.0, 1.0, 0.0)); cs[1] = normalize(vec3(.75, .70, .0)); cs[2] = normalize(vec3(-.75, .70, .0));
    cs[3] = normalize(vec3(.0, .62, .80)); cs[4] = normalize(vec3(.0, .62, -.80)); cs[5] = normalize(vec3(.62, .55, .58)); cs[6] = normalize(vec3(-.62, .55, .58));
    float best = 9.0, second = 9.0;
    for (int i = 0; i < 7; ++i) { float dd = distance(d, cs[i]); if (dd < best) { second = best; best = dd; } else if (dd < second) second = dd; }
    float groove = 1.0 - smoothstep(.02, .05, second - best);
    c = mix(c, tone(vec3(.60, .44, .22), vec3(1.0, .86, .56), shade), (1.0 - smoothstep(.0, .35, best)) * .5);
    return mix(c, tone(vec3(.36, .24, .10), vec3(.66, .46, .24), shade), groove * .85);
  }
  vec3 h = headSpace(p, HEAD_PIVOT);
  vec3 c = tone(vec3(.30, .50, .34), vec3(.66, .86, .58), shade);
  float jaw = disc(h.xy - vec2(0.0, .02), vec2(.24, .12)) * smoothstep(.55, .70, h.z);
  c = mix(c, tone(vec3(.70, .78, .52), vec3(.96, 1.0, .82), shade), jaw * .8);
  if (h.z > .60) {
    vec2 e = eye(vec2(abs(h.x) - .14, h.y - .19), vec2(.055, .062), vec2(-.016, .02));
    c = mix(c, INK, e.x);
    c = mix(c, vec3(1.0, .97, .90), e.y);
    vec3 m = vec3(abs(h.x), h.y, 0.0);
    float smile = strand(m, vec3(0.0, .05, 0.0), vec3(.06, .065, 0.0), .008);
    c = mix(c, INK, (1.0 - smoothstep(-.003, .007, smile)));
    c = mix(c, vec3(.96, .62, .55), disc(vec2(abs(h.x), h.y) - vec2(.24, .09), vec2(.06, .035)) * .45);
  }
  return c;
}
`;

  var SPECIES = { shiba: SHIBA, owl: OWL, squirrel: SQUIRREL, pigeon: PIGEON, turtle: TURTLE };
  var CRITTERS = {
    A: { kind: "shiba", name: "小柴", job: "帶路、問你資料" },
    B: { kind: "owl", name: "貓頭鷹", job: "查學校、獎學金" },
    C: { kind: "squirrel", name: "松鼠", job: "算成本、缺口、貸款" },
    D: { kind: "pigeon", name: "信鴿", job: "學費怎麼匯、生活費怎麼刷" },
    E: { kind: "turtle", name: "烏龜", job: "檢查有沒有說錯、把關" },
  };

  // ---------- 動作：物理式的跳、拍、歪頭 ----------
  function easeOut(t) { return 1 - Math.pow(1 - t, 3); }
  // 跳一下：預備蹲（0-0.16）→ 起跳拉長、拋物線（0.16-0.66）→ 落地壓扁、彈簧衰減回原狀（0.66-1）
  function hopPose(t, height) {
    if (t < .16) { var a = Math.sin(Math.PI * .5 * t / .16); return { y: 0, squash: .10 * a }; }
    if (t < .66) {
      var u = (t - .16) / .5;
      var v = 1 - 2 * u; // 速度方向：上升正、下降負
      return { y: 4 * height * u * (1 - u), squash: -.08 * Math.abs(v) };
    }
    var w = (t - .66) / .34;
    return { y: 0, squash: .08 * Math.exp(-6 * w) * Math.cos(w * 9.5) };
  }

  // ---------- 共用渲染器：整頁只開一個 WebGL，輪流畫每隻動物，再貼到各自的 2D 畫布 ----------
  // 瀏覽器同時最多約 16 個 WebGL；頁面上動物一多就會掉。共用一個就沒有上限，也比較省電。
  var MAX_PX = 512;
  var shared = null;

  function compile(gl, source) {
    var program = gl.createProgram();
    var pairs = [[gl.VERTEX_SHADER, "attribute vec2 aPoint; void main() { gl_Position = vec4(aPoint, 0.0, 1.0); }"], [gl.FRAGMENT_SHADER, source]];
    for (var i = 0; i < pairs.length; i++) {
      var shader = gl.createShader(pairs[i][0]);
      gl.shaderSource(shader, pairs[i][1]);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) { if (root.console) console.warn(gl.getShaderInfoLog(shader)); return null; }
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
    return {
      program: program,
      aPoint: gl.getAttribLocation(program, "aPoint"),
      uSize: gl.getUniformLocation(program, "uSize"),
      uTurn: gl.getUniformLocation(program, "uTurn"),
      uExpr: gl.getUniformLocation(program, "uExpr"),
      uPose: gl.getUniformLocation(program, "uPose"),
    };
  }

  function renderer() {
    if (shared !== null) return shared || null;
    var canvas = document.createElement("canvas");
    canvas.width = canvas.height = MAX_PX;
    var gl = canvas.getContext("webgl", { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: "low-power" });
    if (!gl) { shared = false; return null; }
    var buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    shared = { canvas: canvas, gl: gl, programs: {}, items: new Set(), frame: 0, lost: false };
    canvas.addEventListener("webglcontextlost", function (e) {
      e.preventDefault();
      shared.lost = true;
      shared.items.forEach(function (it) { it.fallback(); });
    });
    return shared;
  }

  function programFor(r, kind) {
    if (!(kind in r.programs)) r.programs[kind] = compile(r.gl, COMMON + SPECIES[kind] + MAIN);
    return r.programs[kind];
  }

  // 一個共用的動畫迴圈：只重畫在畫面上、而且正在動的動物
  function tick(now) {
    var r = shared;
    r.frame = 0;
    if (r.lost || paused) return;
    var again = false;
    r.items.forEach(function (it) {
      if (!it.visible || document.hidden || !it.host.isConnected) return;
      if (it.needsDraw(now)) { it.draw(now); again = true; }
    });
    if (again) r.frame = root.requestAnimationFrame(tick);
  }
  var paused = false;
  function pause(on) { paused = !!on; if (!paused) wake(); } // 被抽屜蓋住時先休息，把效能讓給正在動的東西
  function wake() { if (shared && !shared.frame && !shared.lost) shared.frame = root.requestAnimationFrame(tick); }
  if (typeof document !== "undefined") document.addEventListener("visibilitychange", function () { if (!document.hidden) wake(); });

  /**
   * 掛一隻動物到 host（一個空的元素）。opts.size 是顯示的像素邊長，opts.fallback 是沒有 WebGL 時的圖片網址。
   * 回傳 { set(state), turn(x, y), hop(), canvas }；state 是 "idle" | "think" | "work" | "happy" | "sleep"。
   */
  function mount(host, kind, opts) {
    opts = opts || {};
    if (!SPECIES[kind]) return null;
    var r = renderer();
    var size = opts.size || 120;
    var px = Math.min(MAX_PX, Math.round(size * 2));
    var prog = r && programFor(r, kind);
    if (!r || !prog) return null;

    var canvas = document.createElement("canvas");
    canvas.className = "critter-canvas";
    canvas.width = canvas.height = px;
    canvas.style.width = canvas.style.height = size + "px";
    canvas.setAttribute("aria-hidden", "true");
    var ctx = canvas.getContext("2d");

    var reduced = root.matchMedia ? root.matchMedia("(prefers-reduced-motion: reduce)") : { matches: false };
    var state = opts.state || "idle";
    var stateSince = performance.now();
    var hopStart = -1e9, blinkStart = -1e9;
    var yaw = opts.yaw || 0, pitch = 0, targetYaw = yaw, targetPitch = 0;
    var tilt = 0, tiltTarget = 0, drawnOnce = false;
    var lastIdleDraw = 0;

    var item = {
      host: host,
      visible: true,
      needsDraw: function (now) {
        if (!drawnOnce) return true;
        var settling = Math.abs(targetYaw - yaw) + Math.abs(targetPitch - pitch) + Math.abs(tiltTarget - tilt) > .002;
        var hopping = now - hopStart < 640;
        var blinking = now - blinkStart >= 0 && now - blinkStart < 150;
        if (settling || hopping || blinking) return true;
        if (reduced.matches) return false;
        if (state === "idle" || state === "sleep") return now - lastIdleDraw > 66; // 呼吸只要每秒約 15 格
        return true;
      },
      draw: function (now) {
        var gl = r.gl;
        var t = (now - stateSince) / 1000;
        var expr = [1, 0, 0, 0];
        var pose = [0, 0, 0, 0];
        var still = reduced.matches;
        if (!still) pose[1] = .012 * Math.sin(now / 510);
        tiltTarget = 0;
        if (state === "think" && !still) {
          tiltTarget = .16 * Math.sin(t * 1.1);
          targetPitch = .10;
          expr[1] = .15 * Math.sin(t * 2.0);
        } else if (state === "work" && !still) {
          var period = .62, phase = (t % period) / period;
          var hp = hopPose(phase, .06);
          pose[0] = hp.y; pose[1] += hp.squash;
          expr[1] = .55 * Math.sin(t * 15.0) * (phase > .16 && phase < .66 ? 1 : .25);
          expr[2] = .4 * Math.max(0, Math.sin(t * 9));
        } else if (state === "happy") {
          expr[3] = easeOut(Math.min(1, t / .25));
          if (!still) expr[1] = .45 * Math.sin(t * 11.0) * Math.exp(-t * .8);
        } else if (state === "sleep") {
          expr[0] = .05;
          if (!still) pose[1] = .025 * Math.sin(now / 900);
          pose[3] = .06;
        }
        var hopT = (now - hopStart) / 640;
        if (hopT >= 0 && hopT < 1 && !still) { var hop = hopPose(hopT, .22); pose[0] += hop.y; pose[1] += hop.squash; }
        var blinkT = (now - blinkStart) / 150;
        if (blinkT >= 0 && blinkT < 1 && state !== "sleep") expr[0] = 1 - Math.sin(Math.PI * blinkT) * .97;
        tilt += (tiltTarget - tilt) * .08;
        pose[2] = tilt;
        yaw += (targetYaw - yaw) * .12;
        pitch += (targetPitch - pitch) * .12;

        gl.viewport(0, 0, px, px);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.useProgram(prog.program);
        gl.enableVertexAttribArray(prog.aPoint);
        gl.vertexAttribPointer(prog.aPoint, 2, gl.FLOAT, false, 0, 0);
        gl.uniform2f(prog.uSize, px, px);
        gl.uniform2f(prog.uTurn, yaw, pitch + .06);
        gl.uniform4f(prog.uExpr, expr[0], expr[1], expr[2], expr[3]);
        gl.uniform4f(prog.uPose, pose[0], pose[1], pose[2], pose[3]);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        // WebGL 的原點在左下：畫在共用畫布左下角 px×px 的區塊，對應圖片座標是 (0, MAX_PX - px)
        ctx.clearRect(0, 0, px, px);
        ctx.drawImage(r.canvas, 0, MAX_PX - px, px, px, 0, 0, px, px);
        drawnOnce = true;
        lastIdleDraw = now;
      },
      fallback: function () {
        canvas.remove();
        host.classList.remove("has-3d");
        if (opts.fallback && !host.querySelector("img")) {
          var img = document.createElement("img");
          img.src = opts.fallback; img.alt = ""; img.width = img.height = size;
          host.appendChild(img);
        }
      },
    };

    var blinkTimer = root.setInterval(function () {
      if (!host.isConnected) { root.clearInterval(blinkTimer); r.items.delete(item); return; }
      if (document.hidden || !item.visible || state === "sleep") return;
      blinkStart = performance.now() + Math.random() * 1200;
      wake();
    }, 3800 + Math.random() * 1600);
    if (root.IntersectionObserver) {
      new IntersectionObserver(function (entries) { item.visible = entries[0].isIntersecting; if (item.visible) wake(); }).observe(host);
    }
    host.appendChild(canvas);
    host.classList.add("has-3d");
    r.items.add(item);
    item.draw(performance.now());
    wake();

    return {
      canvas: canvas,
      set: function (next) {
        if (next === state) return;
        if (next === "happy") hopStart = performance.now();
        state = next; stateSince = performance.now();
        if (next !== "think") targetPitch = 0;
        wake();
      },
      turn: function (x, y) { targetYaw = x; targetPitch = y || 0; wake(); },
      hop: function () { hopStart = performance.now(); wake(); },
      destroy: function () { root.clearInterval(blinkTimer); r.items.delete(item); canvas.remove(); },
    };
  }

  /** 趁畫面閒著，一次準備一隻，換動物時才不會頓一下。 */
  function warm() {
    var r = renderer(), list = Object.keys(SPECIES);
    var idle = root.requestIdleCallback || function (f) { return root.setTimeout(f, 200); };
    (function next() { var k = list.shift(); if (!r || r.lost || !k) return; idle(function () { programFor(r, k); next(); }); })();
  }

  root.Critters3D = { mount: mount, warm: warm, pause: pause, CRITTERS: CRITTERS, KINDS: Object.keys(SPECIES) };
})(typeof globalThis !== "undefined" ? globalThis : this);
