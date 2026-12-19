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
// 每隻動物同一組控制桿，接到自己的零件上：
//          uAct.x          uAct.y              uAct.z    uAct.w | uProp.x       uProp.y       uProp.z       uProp.w
// 小柴      耳朵垂豎        舉左爪              揮手      點頭   | 金幣高度      金幣翻轉      帽子高度      帽子旋轉
// 貓頭鷹    羽角垂豎        手上的書打開多少               點頭   |               翻頁角度
// 松鼠      腮幫子鼓起      雙手舉高                       點頭   | 橡果高度                    尾巴蓬多大
// 信鴿                      頭往前伸（走路一頓）            點頭   | 信封高度      信封左右      胸口鼓起
// 烏龜                      縮進殼裡                       點頭   | 徽章發亮
uniform vec4 uAct;
uniform vec4 uMove;     // x 身體左右走、y 轉頭、z 眼神左右、w 眼神上下
uniform vec4 uProp;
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
  p.x -= uMove.x;
  p.y -= uPose.x;
  float sy = 1.0 - uPose.y;
  float sxz = inversesqrt(max(sy, .2));
  p.yz -= vec2(FEET, 0.0);
  p.yz = spin(uPose.w) * p.yz;
  p.yz += vec2(FEET, 0.0);
  vec3 q = vec3(p.x / sxz, (p.y - FEET) / sy + FEET, p.z / sxz);
  return vec4(q, min(sy, sxz));
}
// 頭部繞脖子轉：歪頭、點頭、轉頭
vec3 headSpace(vec3 p, vec3 pivot) {
  p -= pivot;
  p.xy = spin(uPose.z) * p.xy;
  p.yz = spin(uAct.w) * p.yz;
  p.xz = spin(uMove.y) * p.xz;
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
vec3 coinSpace(vec3 p) { vec3 c = p - vec3(.64, -.49 + uProp.x, .34); c.xz = spin(-.50) * c.xz; c.xy = spin(-.24) * c.xy; c.yz = spin(uProp.y) * c.yz; return c; }
vec2 scene(vec3 p0) {
  vec4 b = bodySpace(p0); vec3 p = b.xyz;
  vec3 h = headSpace(p, HEAD_PIVOT);
  vec3 ear = vec3(abs(h.x) - .42, h.y - .27, h.z + .10); ear.xy = spin(.22 + uAct.x * .95) * ear.xy; ear.y -= .12; // 以耳根為支點
  float ears = merge(oval(ear, vec3(.178, .20, .157)), oval(ear - vec3(0.0, .16, 0.0), vec3(.095, .111, .098)), .10);
  float head = oval(h - vec3(0.0, -.015, .07), vec3(.60, .47, .47));
  head = merge(head, oval(h - vec3(0.0, -.18, .29), vec3(.38, .23, .27)), .14);
  head = merge(head, ears, .12);
  float chest = oval(p - vec3(0.0, -.45, -.1), vec3(.47, .36, .35));
  // 左爪可以舉起來揮，手臂從肩膀接過去
  float up = clamp(uAct.y, 0.0, 1.15);
  vec3 palm = mix(vec3(-.23, -.64, .18), vec3(-.72, -.06, .34), up); palm.x += uAct.z * up; palm.y -= abs(uAct.z) * .25 * up;
  float left = oval(p - palm, mix(vec3(.18, .146, .23), vec3(.145, .155, .14), min(up, 1.0)));
  left = merge(left, strand(p, vec3(-.36, -.50, .10), palm, .10) + (1.0 - smoothstep(.0, .35, up)) * .3, .07);
  float paws = min(left, oval(p - vec3(.23, -.64, .18), vec3(.18, .146, .23)));
  vec3 t = p - vec3(-.29, -.54, -.26); t.xz = spin(uExpr.y) * t.xz; t += vec3(-.29, -.54, -.26);
  vec3 curl = t - vec3(-.57, -.33, -.25);
  float coil = max(length(vec2(length(curl.xy) - .195, curl.z)) - .091, -curl.y - .13);
  float tail = merge(coil, strand(t, vec3(-.29, -.54, -.26), vec3(-.61, -.46, -.25), .094), .084);
  vec2 hit = vec2(merge(merge(head, chest, .16), merge(paws, tail, .055), .082), 1.0);
  vec3 hat = h - vec3(.03, .49 + uProp.z, -.15); hat.xy = spin(.20 + uProp.w) * hat.xy;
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
    c = mix(c, vec3(.89, .55, .45), lining * .71 * (1.0 - smoothstep(.12, .4, abs(uAct.x))));
    if (h.z > .29) {
      vec2 e = eye(spin(.14) * vec2(abs(h.x - uMove.z) - .224, h.y - .020 - uMove.w), vec2(.067, .057), vec2(h.x < 0.0 ? -.02 : -.02, .016));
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
vec3 bookSpace(vec3 p) { vec3 k = p - vec3(0.0, -.50, .66); k.yz = spin(.62) * k.yz; return k; }
vec2 scene(vec3 p0) {
  vec4 b = bodySpace(p0); vec3 p = b.xyz;
  vec3 h = headSpace(p, HEAD_PIVOT);
  float head = oval(h - vec3(0.0, .20, .04), vec3(.56, .46, .47));
  vec3 tuft = vec3(abs(h.x) - .36, h.y - .58, h.z + .02); tuft.xy = spin(-.55 + uAct.x) * tuft.xy;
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
  float open = clamp(uAct.y, 0.0, 1.1);
  if (open > .04) { // 書：兩片往上開的書頁，中間那張繞書脊翻過去
    vec3 k = bookSpace(p) / open;
    vec3 half_ = vec3(abs(k.x), k.yz); half_.xy = spin(.30) * half_.xy;
    float cover = box(half_ - vec3(.20, -.015, 0.0), vec3(.185, .010, .205), .014) * open;
    float sheets = box(half_ - vec3(.19, .018, 0.0), vec3(.170, .014, .185), .008) * open;
    vec3 leaf = k; leaf.xy = spin(uProp.y - .30) * leaf.xy;
    sheets = min(sheets, box(leaf - vec3(.175, .05, 0.0), vec3(.160, .004, .180), .006) * open);
    if (cover < hit.x) hit = vec2(cover, 4.0);
    if (sheets < hit.x) hit = vec2(sheets, 5.0);
  }
  return vec2(hit.x * b.w, hit.y);
}
vec3 paint(float id, vec3 p, float shade) {
  if (id == 4.0) return tone(vec3(.13, .30, .52), vec3(.36, .60, .90), shade);
  if (id == 5.0) { vec3 k = bookSpace(p) / max(uAct.y, .1); float ink = (1.0 - smoothstep(.006, .014, abs(mod(k.z + .02, .062) - .031))) * step(.05, abs(k.x)) * step(abs(k.x), .30) * step(abs(k.z), .15); return mix(tone(vec3(.80, .72, .60), vec3(1.0, .98, .93), shade), vec3(.62, .54, .46), ink * .55); }
  if (id == 3.0) return tone(vec3(.80, .45, .12), vec3(1.0, .74, .32), shade);
  vec3 h = headSpace(p, HEAD_PIVOT);
  vec3 c = tone(vec3(.40, .29, .22), vec3(.80, .64, .49), shade);
  vec3 cream = tone(vec3(.80, .69, .56), vec3(1.0, .95, .86), shade);
  // 臉盤：兩個圓連成的心形淺色區
  vec2 f = vec2(abs(h.x), h.y), look = vec2(h.x < 0.0 ? -uMove.z : uMove.z, uMove.w) * 1.5;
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
    vec2 e = eye(q - look, vec2(.085, .09), vec2(-.025, .03));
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
  head = merge(head, oval(vec3(abs(h.x), h.yz) - vec3(.22 + .05 * uAct.x, .03, .27), vec3(.20, .16, .16) * (1.0 + .28 * uAct.x)), .10);
  vec3 ear = vec3(abs(h.x) - .29, h.y - .56, h.z - .02); ear.xy = spin(.30) * ear.xy;
  head = merge(head, oval(ear, vec3(.11, .19, .075)), .07);
  float body = oval(p - vec3(0.0, -.47, .0), vec3(.38, .38, .33));
  float feet = min(oval(p - vec3(-.18, -.80, .14), vec3(.12, .07, .17)), oval(p - vec3(.18, -.80, .14), vec3(.12, .07, .17)));
  vec3 hand = mix(vec3(.10, -.40, .36), vec3(.17, -.21, .50), clamp(uAct.y, -.3, 1.2)); vec3 side = vec3(abs(p.x), p.yz);
  float arms = strand(side, vec3(.25, -.30, .16), hand, .072);
  // 尾巴：從身後往上捲，擺動以尾巴根部為支點
  vec3 t = p - vec3(.10, -.62, -.30); t.xy = spin(uExpr.y * .35) * t.xy; t += vec3(.10, -.62, -.30);
  t.x -= .50 * smoothstep(-.75, .30, t.y); // 尾巴往身體一側彎，正面也看得到
  float puff = 1.0 + .30 * uProp.z;
  float tail = oval(t - vec3(0.0, -.50, -.40), vec3(.24, .22, .24));
  tail = merge(tail, oval(t - vec3(0.0, -.15, -.62), vec3(.27, .27, .24) * puff), .14);
  tail = merge(tail, oval(t - vec3(0.0, .25, -.55), vec3(.32, .29, .28) * puff), .14);
  tail = merge(tail, oval(t - vec3(0.0, .58, -.44), vec3(.25, .22, .23) * puff), .14);
  tail = merge(tail, oval(t - vec3(0.0, .70, -.18), vec3(.17, .15, .16)), .12);
  float fur = merge(merge(head, body, .14), merge(feet, arms, .06), .06);
  fur = merge(fur, tail, .08);
  vec2 hit = vec2(fur, 1.0);
  vec3 n = p - vec3(0.0, uProp.x, .04 * step(.02, uProp.x));
  float nut = oval(n - vec3(0.0, -.44, .45), vec3(.115, .135, .105));
  if (nut < hit.x) hit = vec2(nut, 4.0);
  float cap = oval(n - vec3(0.0, -.335, .45), vec3(.13, .065, .12));
  cap = min(cap, strand(n, vec3(0.0, -.30, .45), vec3(.02, -.23, .45), .018));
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
    vec2 e = eye(vec2(abs(h.x - uMove.z) - .18, h.y - .21 - uMove.w), vec2(.064, .072), vec2(-.019, .024));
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
vec3 crown(vec3 p) { vec3 h = headSpace(p, HEAD_PIVOT); h.z -= .17 * uAct.y; h.y += .03 * uAct.y; return h; }
vec3 bagSpace(vec3 p) { vec3 q = p - vec3(.26 + uProp.y, -.42 + uProp.x, .40 + .12 * step(.02, uProp.x)); q.xz = spin(-.35) * q.xz; q.xy = spin(-.12) * q.xy; return q; }
vec2 scene(vec3 p0) {
  vec4 b = bodySpace(p0); vec3 p = b.xyz;
  vec3 h = crown(p);
  float head = oval(h - vec3(0.0, .28, .14), vec3(.38, .35, .34));
  float body = oval(p - vec3(0.0, -.36 + .03 * uProp.z, -.02 + .05 * uProp.z), vec3(.48, .46, .50) * (1.0 + .13 * uProp.z));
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
  vec3 h = crown(p);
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
    vec2 f = vec2(abs(h.x) - .165, h.y - .32), look = vec2(h.x < 0.0 ? -uMove.z : uMove.z, uMove.w);
    float ring = disc(f, vec2(.072, .074));
    c = mix(c, tone(vec3(.85, .45, .15), vec3(1.0, .66, .30), shade), ring * (1.0 - uExpr.w));
    vec2 e = eye(f - look, vec2(.05, .054), vec2(-.014, .018));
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
vec3 peek(vec3 p) { return headSpace(p, HEAD_PIVOT) - vec3(0.0, -.40, -.58) * uAct.y; }
vec2 scene(vec3 p0) {
  vec4 b = bodySpace(p0); vec3 p = b.xyz;
  vec3 h = peek(p);
  float shell = oval(p - vec3(0.0, -.34, -.12), vec3(.64, .44, .58));
  shell = max(shell, -(p.y + .56));
  float rim = oval(p - vec3(0.0, -.52, -.12), vec3(.70, .09, .63));
  vec2 hit = vec2(merge(shell, rim, .05), 2.0);
  float head = oval(h - vec3(0.0, .14, .44), vec3(.35, .33, .31));
  float neck = strand(p, vec3(0.0, -.38, .22 - .30 * max(uAct.y, 0.0)), mix(vec3(0.0, -.06, .42), vec3(0.0, -.36, -.06), uAct.y), .15);
  vec3 q = p; p.y -= .28 * max(uAct.y, 0.0); p.xz *= 1.0 + .22 * max(uAct.y, 0.0); // 腳也跟著收
  float legs = min(min(oval(p - vec3(-.44, -.68, .30), vec3(.15, .13, .16)), oval(p - vec3(.44, -.68, .30), vec3(.15, .13, .16))),
                   min(oval(p - vec3(-.42, -.70, -.46), vec3(.14, .12, .15)), oval(p - vec3(.42, -.70, -.46), vec3(.14, .12, .15))));
  p = q;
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
    c += vec3(.30, .24, .10) * uProp.x * (.6 + .4 * smoothstep(.04, .0, abs(bd.x + bd.y - .20 + .40 * uProp.x)));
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
  vec3 h = peek(p);
  vec3 c = tone(vec3(.30, .50, .34), vec3(.66, .86, .58), shade);
  float jaw = disc(h.xy - vec2(0.0, .02), vec2(.24, .12)) * smoothstep(.55, .70, h.z);
  c = mix(c, tone(vec3(.70, .78, .52), vec3(.96, 1.0, .82), shade), jaw * .8);
  if (h.z > .60) {
    vec2 e = eye(vec2(abs(h.x - uMove.z) - .14, h.y - .19 - uMove.w), vec2(.055, .062), vec2(-.016, .02));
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
      uAct: gl.getUniformLocation(program, "uAct"),
      uMove: gl.getUniformLocation(program, "uMove"),
      uProp: gl.getUniformLocation(program, "uProp"),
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

  // ---------- 動作庫 ----------
  // 每個部位是一條頻道。要有慣性的（頭、耳朵、爪子、走動）用彈簧追目標：身體先到，耳朵晚到還會多晃一下；
  // 有自己物理軌跡的（跳、拋金幣、拋帽子、揮手）直接照時間算。
  var SPRING = { tilt: [9, .62], lean: [10, .7], smile: [15, 1], ear: [15, .38], paw: [15, .58], nod: [15, .55], head: [10, .66], gx: [22, 1], gy: [22, 1], x: [8, .85], lid: [14, 1] };
  var TAU = Math.PI * 2;
  function bell(u) { return Math.sin(Math.PI * Math.max(0, Math.min(1, u))); }
  function hold(u, a, b) { u = Math.max(0, Math.min(1, u)); return easeOut(Math.min(1, u / a)) * (1 - easeOut(Math.max(0, (u - b) / (1 - b)))); } // 快進、停住、慢退
  function toss(u, top) { return u > 0 && u < 1 ? 4 * top * u * (1 - u) : 0; } // 拋物線
  /** 持續的狀態：t 是進入這個狀態的秒數。 */
  var STATES = {
    idle: function (t) { return { tail: .12 * Math.sin(t * 1.7) }; },
    listen: function (t) { return { ear: -.22, tilt: .15, lean: .05, gy: -.012, tail: .28 * Math.sin(t * 4.5) }; }, // 你在打字：歪頭、豎耳、看著輸入框
    read: function (t) { return { lean: .07, nod: .12, ear: -.12, gx: .026 * Math.sin(t * 4.6), gy: -.012, tail: .1 * Math.sin(t * 2) }; }, // 讀文件：眼睛一行一行掃
    think: function (t) { // 踱步：走過去、轉身、走回來；眼睛往上看
      var w = TAU * t / 3.4; return { x: .36 * Math.sin(w), head: -.55 * Math.cos(w), gx: .016 * Math.cos(w), gy: .016, y: .03 * Math.abs(Math.sin(t * 7.4)), squash: .02 * Math.cos(t * 14.8), tail: .2 * Math.sin(t * 3.7), tilt: .05 * Math.sin(w) };
    },
    count: function (t) { // 算錢：一枚一枚拋金幣，頭跟著金幣上下
      var u = t % .95 / .95, f = (u - .12) / .76; return { coin: toss(f, .62), coinSpin: TAU * 2 * Math.max(0, Math.min(1, f)), gx: .02, gy: toss(f, .03), head: -.28, nod: -toss(f, .16), squash: .05 * bell(u < .12 ? u / .12 * .5 + .5 : u > .88 ? (u - .88) / .12 * .5 : 0), ear: -.1, tail: .25 * Math.sin(t * 6.6) };
    },
    work: function (t) { var u = t % .62 / .62, hp = hopPose(u, .06); return { y: hp.y, squash: hp.squash, tail: .55 * Math.sin(t * 15) * (u > .16 && u < .66 ? 1 : .25), mouth: .4 * Math.max(0, Math.sin(t * 9)) }; },
    talk: function (t) { return { mouth: .22 + .42 * Math.abs(Math.sin(t * 8.2) * Math.sin(t * 2.9 + 1)), nod: .045 * Math.sin(t * 4.1), tilt: .05 * Math.sin(t * 1.9), tail: .3 * Math.sin(t * 5), ear: -.06 }; },
    happy: function (t) { return { smile: 1, tail: .5 * Math.sin(t * 11), ear: -.1, tilt: .05 * Math.sin(t * 3) }; },
    worry: function (t) { return { ear: .85, nod: .13, lid: .34, gy: -.012, squash: .035, tilt: .05 * Math.sin(t * .9), tail: .05 * Math.sin(t) }; }, // 錢不夠：耳朵垂下來、頭低低的
    want: function (t) { var u = t % .5 / .5; return { ear: -.3, y: .05 * bell(u), squash: -.03 * bell(u), gy: .012, mouth: .35, tail: .6 * Math.sin(t * 14) }; }, // 檔案拖過來了：等著接
    enjoy: function (t) { return { smile: 1, ear: .45, tilt: .16 * Math.sin(t * 2.2), squash: .03, tail: .45 * Math.sin(t * 9) }; }, // 被摸頭
    sleep: function (t) { return { lid: .95, nod: .2, ear: .4, lean: .05, squash: .03 * Math.sin(t * 1.6) }; },
  };
  /** 一次性的動作：u 是 0 到 1 的進度，sec 是秒數；疊加在目前狀態上。 */
  var MOVES = {
    hop: [640, function (u) { var hp = hopPose(u, .22); return { y: hp.y, squash: hp.squash, ear: -.25 + .7 * u }; }],
    wave: [1700, function (u, sec) { var k = hold(u, .18, .78); return { paw: k, wave: .13 * Math.sin(sec * 13.5) * k, tilt: -.12 * k, smile: k, tail: .4 * Math.sin(sec * 11) * k }; }],
    nod: [760, function (u) { return { nod: .30 * Math.max(0, Math.sin(TAU * u * 2)) * (1 - u * .5), ear: .12 * bell(u) }; }],
    shake: [800, function (u) { return { head: .42 * Math.sin(TAU * u * 2.5) * (1 - u), ear: .3 * bell(u) }; }],
    coin: [1150, function (u) { var f = (u - .14) / .7; return { coin: toss(f, .72), coinSpin: TAU * 3 * Math.max(0, Math.min(1, f)), head: -.3 * bell(u), nod: -toss(f, .22), gy: toss(f, .03), gx: .02 * bell(u), squash: u < .14 ? .07 * bell(u / .14) : u > .84 ? .06 * bell((u - .84) / .16) : 0 }; }],
    celebrate: [2300, function (u, sec) { // 蹲、跳、把帽子拋上去，落地抬頭等，帽子掉回頭上再壓一下
      var hp = hopPose(Math.min(1, u / .36), .34), f = (u - .12) / .66, landed = u > .78 ? (u - .78) / .22 : -1;
      return { y: hp.y, squash: hp.squash + (landed >= 0 ? .10 * Math.sin(landed * Math.PI * 2) * (1 - landed) : 0), hat: toss(f, .70), hatSpin: f > 0 && f < 1 ? TAU * f : 0, nod: -.26 * hold(Math.max(0, (u - .2) / .58), .2, .85), paw: hold(u, .12, .72), wave: .08 * Math.sin(sec * 12), smile: u < .16 ? 0 : 1, mouth: .5 * bell(u), tail: .6 * Math.sin(sec * 13), ear: -.2 * bell(u) };
    }],
    yawn: [2300, function (u) { var k = hold(u, .4, .62); return { mouth: 1.1 * k, lid: .95 * k, nod: -.2 * k, ear: .45 * k, squash: -.05 * k }; }],
    look: [2600, function (u) { var d = u < .5 ? -1 : 1, k = hold((u % .5) * 2, .25, .8); return { head: .5 * d * k, gx: -.022 * d * k, ear: -.12 * k }; }],
    twitch: [420, function (u) { return { ear: .5 * Math.sin(TAU * u * 1.5) * (1 - u), tilt: .05 * bell(u) }; }],
    stretch: [1800, function (u, sec) { var k = hold(u, .3, .7); return { squash: .15 * k, lean: .2 * k, lid: .8 * k, ear: .3 * k, tail: .5 * Math.sin(sec * 8) * k }; }],
    startle: [760, function (u) { var hp = hopPose(u, .13); return { y: hp.y, squash: hp.squash, ear: -.4 * (1 - u), mouth: .5 * (1 - u), tail: .3 * (1 - u) }; }],
    bow: [1200, function (u) { var k = hold(u, .3, .65); return { lean: .26 * k, nod: .22 * k, smile: k, ear: .2 * k }; }],
  };
  // ---------- 四隻夥伴各自的動作：工作時做自己的事，閒著時有自己的小習慣 ----------
  function ease(u) { u = Math.max(0, Math.min(1, u)); return u * u * (3 - 2 * u); }
  var OWN = {
    owl: { // 查資料：捧著書一頁一頁翻，眼睛跟著字走；招牌動作是把頭整個轉開
      work: function (t) { var u = t % 1.05 / 1.05; return { paw: 1, coinSpin: Math.PI * .80 * ease((u - .55) / .4), nod: .26, head: .16 * Math.sin(t * 3), gx: .020 * Math.sin(t * 6), gy: -.012, tail: .05, tilt: .05 * Math.sin(t * 1.3) }; },
      happy: function (t) { return { smile: 1, tail: .5 + .5 * Math.sin(t * 13), y: .05 * Math.abs(Math.sin(t * 6.5)), ear: -.2 }; },
      moves: { swivel: [2400, function (u) { return { head: 2.5 * hold(u, .26, .66), tilt: .10 * bell(u) }; }], flap: [900, function (u, sec) { return { tail: (.6 + .4 * Math.sin(sec * 22)) * bell(u), y: .10 * bell(u), squash: -.05 * bell(u), ear: -.3 * bell(u) }; }], puzzled: [1500, function (u) { return { tilt: .52 * hold(u, .25, .7), ear: .3 * hold(u, .25, .7) }; }], fluff: [900, function (u, sec) { return { squash: .10 * bell(u), tail: .3 * Math.abs(Math.sin(sec * 24)) * bell(u), x: .012 * Math.sin(sec * 46) * bell(u) }; }] },
      idle: ["swivel", "puzzled", "fluff", "look"], hello: "flap",
    },
    squirrel: { // 算錢：橡果拋上去、接住、塞進腮幫子，尾巴一下一下甩
      work: function (t) { var u = t % .72 / .72, f = (u - .12) / .74, fly = toss(f, .34); return { coin: fly, paw: u < .12 ? u / .12 : u > .86 ? (1 - u) / .14 * .8 : .75, nod: .14 - .24 * fly / .34, gy: -.014 + .026 * fly / .34, squash: u < .14 ? .06 * bell(u / .14) : u > .84 ? .05 * bell((u - .84) / .16) : 0, tail: .5 * Math.sin(t * 8.7), ear: .5 + .5 * Math.sin(t * 2.9) }; },
      happy: function (t) { return { smile: 1, hat: .6, tail: .6 * Math.sin(t * 13), y: .05 * Math.abs(Math.sin(t * 7)) }; },
      moves: { nibble: [1900, function (u, sec) { var k = hold(u, .15, .8); return { coin: .30 * k, paw: .8 * k, ear: (.55 + .45 * Math.sin(sec * 26)) * k, nod: .12 * k, mouth: .2 * k }; }], bristle: [1100, function (u) { return { hat: 1.5 * hold(u, .12, .55), y: .12 * bell(u * 2.2), tail: .3 * Math.sin(u * 30) * (1 - u) }; }], shimmy: [1200, function (u, sec) { return { x: .05 * Math.sin(sec * 15) * bell(u), tilt: .10 * Math.sin(sec * 15 + 1) * bell(u), tail: .6 * Math.sin(sec * 15 + 2) * bell(u) }; }] },
      idle: ["nibble", "shimmy", "look", "bristle"], hello: "bristle",
    },
    pigeon: { // 送信：拍翅膀起飛、在空中晃一下、落地彎腳；走路時頭一頓一頓
      work: function (t) { var u = t % 2 / 2, up = hold(u, .30, .66), air = up > .04 ? 1 : 0; return { y: .34 * up, x: .13 * Math.sin(TAU * u) * up, tilt: -.10 * Math.sin(TAU * u) * up, tail: air ? .55 + .55 * Math.sin(t * 26) : 0, squash: u > .92 ? .09 * bell((u - .92) / .08) : u < .05 ? .08 * bell(u / .05) : -.03 * up, coin: -.04 * up, coinSpin: .05 * Math.sin(t * 5) * up, lean: .08 * up }; },
      happy: function (t) { return { smile: 1, hat: .5 + .4 * Math.sin(t * 4), tail: .4 + .4 * Math.sin(t * 16), tilt: .08 * Math.sin(t * 4) }; },
      moves: { strut: [2300, function (u, sec) { var k = bell(u), b = Math.sin(sec * 11); return { paw: (b > 0 ? 1 : -.35) * k, x: .16 * Math.sin(TAU * u), head: .4 * Math.cos(TAU * u) * k, y: .02 * Math.abs(b) * k }; }], flap: [1100, function (u, sec) { var k = bell(u); return { tail: (.55 + .5 * Math.sin(sec * 25)) * k, y: .22 * k, squash: -.04 * k }; }], letter: [1300, function (u) { var f = (u - .1) / .75; return { coin: toss(f, .62), coinSpin: -.22 * ease(f) * (1 - ease((u - .85) / .15)), nod: -toss(f, .18), gy: toss(f, .02), tail: .25 * bell(u) }; }], coo: [1700, function (u, sec) { var k = hold(u, .25, .75); return { hat: (1 + .25 * Math.sin(sec * 12)) * k, nod: .14 * k, mouth: .3 * k, tilt: .06 * Math.sin(sec * 6) * k }; }] },
      idle: ["strut", "coo", "letter", "look"], hello: "flap",
    },
    turtle: { // 檢查：伸長脖子慢慢看左、看右，看完點頭，徽章亮一下；嚇到或沒事就縮進殼裡
      work: function (t) { var u = t % 2.6 / 2.6; return { paw: -.16, head: u < .72 ? .62 * Math.sin(TAU * u / .72) : 0, gx: u < .72 ? -.02 * Math.sin(TAU * u / .72) : 0, nod: u > .74 ? .30 * Math.abs(Math.sin((u - .74) / .26 * TAU)) : .06, coin: u > .74 ? bell((u - .74) / .26) : 0, tail: .3 * Math.sin(t * 4) }; },
      happy: function (t) { return { smile: 1, coin: .5 + .5 * Math.sin(t * 5), tail: .8 * Math.sin(t * 12), tilt: .10 * Math.sin(t * 4), paw: -.08 }; },
      moves: { hide: [3200, function (u) { return { paw: u < .10 ? ease(u / .10) : u < .46 ? 1 : u < .66 ? 1 - .62 * ease((u - .46) / .16) : .38 * (1 - ease((u - .72) / .24)), gx: u > .5 && u < .78 ? .03 * Math.sin((u - .5) / .28 * TAU) : 0, squash: u < .12 ? .06 * bell(u / .12) : 0 }; }], peek: [1500, function (u) { return { paw: .55 * (1 - ease(u / .45)) - .14 * bell((u - .4) / .6), smile: u > .4 ? bell((u - .4) / .6) : 0 }; }], slow: [1900, function (u) { return { lid: hold(u, .4, .6), nod: .12 * bell(u) }; }], rock: [1500, function (u, sec) { return { tilt: .13 * Math.sin(sec * 8) * bell(u), tail: .8 * Math.sin(sec * 12) * bell(u) }; }] },
      idle: ["hide", "slow", "look", "rock"], hello: "peek",
    },
  };
  var FIDGETS = ["look", "twitch", "coin", "look", "stretch", "twitch"]; // 小柴沒事做的時候，偶爾動一下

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
   * 回傳 { set(state), play(move), touch(), turn(x, y), hop(), canvas }；state 見 STATES，move 見 MOVES。opts.alive 為 true 時，沒事會自己動一動。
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
    var state = opts.state || "idle", stateSince = performance.now(), moves = [], lastTouch = performance.now(), nextFidget = performance.now() + 3000 + Math.random() * 6000;
    var own = OWN[kind] || {}, habits = own.idle || FIDGETS;
    var blinkStart = -1e9, yaw = opts.yaw || 0, pitch = 0, targetYaw = yaw, targetPitch = 0, home = yaw, drawnOnce = false, lastDraw = 0, lastStep = performance.now();
    var pos = {}, vel = {}, unsettled = 0; Object.keys(SPRING).forEach(function (k) { pos[k] = 0; vel[k] = 0; });
    /** 把狀態和進行中的動作加在一起，得到這一刻每個部位要去哪裡。 */
    function goal(now) {
      var out = {}, add = function (x) { for (var k in x) out[k] = (out[k] || 0) + x[k]; };
      add((own[state] && state !== "idle" ? own[state] : STATES[state])(reduced.matches ? 0 : (now - stateSince) / 1000));
      moves = moves.filter(function (m) { return now - m.at < m.ms; });
      moves.forEach(function (m) { if (now >= m.at) add(m.f((now - m.at) / m.ms, (now - m.at) / 1000)); });
      out.smile = Math.min(1, out.smile || 0); out.lid = Math.min(1, out.lid || 0);
      return out;
    }
    function advance(g, now) {
      var left = Math.min(.12, (now - lastStep) / 1000), k, dt; lastStep = now; unsettled = 0;
      if (reduced.matches) { for (k in SPRING) { pos[k] = g[k] || 0; vel[k] = 0; } return; }
      while (left > 0) { dt = Math.min(.012, left); left -= dt; for (k in SPRING) { var w = SPRING[k][0]; vel[k] += (w * w * ((g[k] || 0) - pos[k]) - 2 * SPRING[k][1] * w * vel[k]) * dt; pos[k] += vel[k] * dt; } }
      for (k in SPRING) unsettled = Math.max(unsettled, Math.abs((g[k] || 0) - pos[k]) + Math.abs(vel[k]) * .05);
    }

    var item = {
      host: host,
      visible: true,
      needsDraw: function (now) {
        if (!drawnOnce) return true;
        if (reduced.matches) return item.dirty;
        if (moves.length || unsettled > .004 || Math.abs(targetYaw - yaw) + Math.abs(targetPitch - pitch) > .002 || (now - blinkStart >= 0 && now - blinkStart < 150)) return true;
        if (state === "idle" || state === "sleep") { if (opts.alive) fidget(now); return now - lastDraw > 66; } // 呼吸只要每秒約 15 格
        return true;
      },
      draw: function (now) {
        var gl = r.gl, g = goal(now), still = reduced.matches, blinkT = (now - blinkStart) / 150;
        advance(g, now); item.dirty = false;
        var open = 1 - pos.lid * .95; if (blinkT >= 0 && blinkT < 1 && state !== "sleep") open *= 1 - Math.sin(Math.PI * blinkT) * .97;
        yaw += (targetYaw - yaw) * (still ? 1 : .12); pitch += (targetPitch - pitch) * (still ? 1 : .12);

        gl.viewport(0, 0, px, px);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.useProgram(prog.program);
        gl.enableVertexAttribArray(prog.aPoint);
        gl.vertexAttribPointer(prog.aPoint, 2, gl.FLOAT, false, 0, 0);
        gl.uniform2f(prog.uSize, px, px);
        gl.uniform2f(prog.uTurn, yaw, pitch + .06);
        gl.uniform4f(prog.uExpr, open, g.tail || 0, g.mouth || 0, Math.max(0, Math.min(1, pos.smile)));
        gl.uniform4f(prog.uPose, g.y || 0, (g.squash || 0) + (still ? 0 : .012 * Math.sin(now / 510)), pos.tilt, pos.lean);
        gl.uniform4f(prog.uAct, pos.ear, pos.paw, g.wave || 0, pos.nod);
        gl.uniform4f(prog.uMove, pos.x, pos.head, pos.gx, pos.gy);
        gl.uniform4f(prog.uProp, g.coin || 0, g.coinSpin || 0, g.hat || 0, g.hatSpin || 0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        // WebGL 的原點在左下：畫在共用畫布左下角 px×px 的區塊，對應圖片座標是 (0, MAX_PX - px)
        ctx.clearRect(0, 0, px, px);
        ctx.drawImage(r.canvas, 0, MAX_PX - px, px, px, 0, 0, px, px);
        drawnOnce = true;
        lastDraw = now;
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

    /** 沒人理牠：偶爾動一下，久了打哈欠，再久就睡著。 */
    function fidget(now) {
      var quiet = now - lastTouch; if (state === "sleep" || now < nextFidget) return;
      if (kind !== "shiba") { play(habits[Math.floor(Math.random() * habits.length)]); nextFidget = now + 6000 + Math.random() * 9000; return; }
      if (quiet > 75000) { play("yawn"); root.setTimeout(function () { if (state === "idle" && performance.now() - lastTouch > 75000) setState("sleep"); }, 2200); nextFidget = now + 9000; return; }
      play(quiet > 32000 && Math.random() < .5 ? "yawn" : FIDGETS[Math.floor(Math.random() * FIDGETS.length)]); nextFidget = now + 5200 + Math.random() * 5200;
    }
    function play(name, delay) {
      if (name === "hello") name = own.hello || "wave";
      var m = (own.moves || {})[name] || MOVES[name]; if (!m || reduced.matches) return;
      moves = moves.filter(function (x) { return x.name !== name; }); moves.push({ name: name, at: performance.now() + (delay || 0), ms: m[0], f: m[1] }); wake();
    }
    function setState(next) {
      if (!STATES[next]) next = "idle"; if (next === state) return;
      state = next; stateSince = performance.now(); nextFidget = stateSince + 5200; item.dirty = true; wake();
    }
    /** 有人動了：睡著的話嚇一跳醒來。 */
    function touch() { lastTouch = performance.now(); if (state === "sleep") { setState("idle"); play("startle"); } }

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
      set: function (next) { var was = state; lastTouch = performance.now(); setState(next); if (next === "happy" && was !== "happy") play("hop"); },
      play: function (name, delay) { lastTouch = performance.now(); play(name, delay); },
      touch: touch,
      state: function () { return state; },
      turn: function (x, y) { targetYaw = x === null ? home : x; targetPitch = y || 0; item.dirty = true; wake(); },
      hop: function () { touch(); play("hop"); },
      destroy: function () { root.clearInterval(blinkTimer); r.items.delete(item); canvas.remove(); },
    };
  }

  /** 趁畫面閒著，一次準備一隻，換動物時才不會頓一下。 */
  function warm() {
    var r = renderer(), list = Object.keys(SPECIES);
    var idle = root.requestIdleCallback || function (f) { return root.setTimeout(f, 200); };
    (function next() { var k = list.shift(); if (!r || r.lost || !k) return; idle(function () { programFor(r, k); next(); }); })();
  }

  root.Critters3D = { mount: mount, STATES: Object.keys(STATES), MOVES: Object.keys(MOVES), warm: warm, pause: pause, CRITTERS: CRITTERS, KINDS: Object.keys(SPECIES) };
})(typeof globalThis !== "undefined" ? globalThis : this);
