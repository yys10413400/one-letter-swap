// 모든 문제의 예시 길이 한 글자씩만 바뀌는지 검사: node test/check-puzzles.js
const fs = require("fs"), path = require("path");
const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const src = html.match(/<script id="words">([\s\S]*?)<\/script>/)[1];
const { PUZZLES, EXTRA } = new Function(src + "; return { PUZZLES, EXTRA };")();
let bad = 0, n = 0;
for (const [level, list] of Object.entries(PUZZLES)) for (const p of list) {
  n++;
  const w = p.split(" ");
  if (new Set(w).size !== w.length) { bad++; console.log("겹치는 말:", level, p); }
  for (let i = 1; i < w.length; i++) {
    const d = [...w[i]].filter((c, k) => c !== w[i - 1][k]).length;
    if (w[i].length !== w[i - 1].length || d !== 1) { bad++; console.log("한 글자가 아님:", level, w[i - 1], w[i]); }
  }
}
for (const w of EXTRA) if (!/^[가-힣]{4}$/.test(w)) { bad++; console.log("이상한 낱말:", w); }
console.log(`문제 ${n}개 검사, 잘못 ${bad}개`);
process.exit(bad ? 1 : 0);
