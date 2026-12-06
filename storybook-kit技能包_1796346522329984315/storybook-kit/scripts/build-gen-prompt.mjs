#!/usr/bin/env node
// 拼装出图 prompt：style + visual + 锁画风尾巴（防真人照片脸）。输出整串喂 ImageGen。
const args = process.argv.slice(2);
function argVal(name) { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; }

const LOCK_TAIL = '整幅画面是风格统一的手绘插画作品，包括人物的面部与身体在内的所有元素都以该手绘画风绘制，并非真人照片，没有写实人脸。';

const style = argVal('--style');
const visual = argVal('--visual');
if (!style || !visual) {
  console.error('用法: node build-gen-prompt.mjs --style "<style_prompt>" --visual "<画面描述>"');
  process.exit(1);
}
process.stdout.write(`${style}，${visual}${LOCK_TAIL}\n`);
