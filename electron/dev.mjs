// npm run desktop:dev — Vite 개발 서버를 띄우고 Electron이 그 주소를 연다.
// 추가 의존성(concurrently, wait-on) 없이 Vite JS API를 쓴다. Electron 창을 닫으면 서버도 끝난다.
import { createServer } from 'vite';
import { spawn } from 'node:child_process';
import electronPath from 'electron'; // Node에서 import하면 실행 파일 경로(문자열)

// 5173이 쓰이고 있으면 Vite가 다음 빈 포트를 고른다(그 포트 출처의 IndexedDB는 따로)
const server = await createServer();
await server.listen();
const url = server.resolvedUrls?.local[0] ?? 'http://localhost:5173/';
console.log(`[desktop:dev] Vite ${url} → Electron`);

// 추가 인자는 Electron에 넘긴다: npm run desktop:dev -- --remote-debugging-port=9333
const child = spawn(electronPath, ['.', ...process.argv.slice(2)], {
  stdio: 'inherit',
  env: { ...process.env, VITE_DEV_SERVER_URL: url.replace(/\/$/, '') },
});

const stop = async (code = 0) => {
  await server.close();
  process.exit(code);
};
child.on('exit', (code) => void stop(code ?? 0));
process.on('SIGINT', () => {
  child.kill();
  void stop(0);
});
