// 写入 js/build.js：模型名 + 开始时间 + 模型用时（请求收到 -> 打戳时刻）
// 用法: node tools/stamp.mjs [开始时间ISO] [模型名]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const startIso = process.argv[2] || new Date().toISOString();
const model = process.argv[3] || 'zwcm-deepseek-v4.1-flash-1017';
const startedAt = new Date(startIso).getTime();
const usedMs = Date.now() - startedAt;
const body = `// 构建信息（由 tools/stamp.mjs 写入，勿手改）
export const BUILD = {
  model: ${JSON.stringify(model)},
  startedAt: ${startedAt},
  usedMs: ${usedMs},
};
`;
fs.writeFileSync(path.join(ROOT, 'js', 'build.js'), body, 'utf8');
const m = Math.floor(usedMs / 60000);
const s = Math.round((usedMs % 60000) / 1000);
console.log(`stamped model=${model} startedAt=${new Date(startedAt).toISOString()} usedMs=${usedMs} (${m} 分 ${s} 秒)`);