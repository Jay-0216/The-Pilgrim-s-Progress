import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  // 하위 세션 worktree(.claude/worktrees)·빌드 결과물의 HTML을 진입점으로 잘못 잡지 않게 한다
  optimizeDeps: { entries: ['index.html'] },
  server: {
    port: 5173,
    // 다른 세션 작업 폴더·생성물이 바뀔 때마다 게임 화면이 강제 새로고침되던 문제 방지
    watch: { ignored: ['**/.claude/**', '**/dist/**', '**/release/**', '**/assets_src/**', '**/tools/video/**'] },
    // 개발 전용: 로컬 AI(Ollama) 프록시. 브라우저 → 같은 출처 /ollama → 127.0.0.1:11434.
    // vite build/preview에는 적용되지 않는다. Origin을 비워 Ollama CORS(OLLAMA_ORIGINS) 설정이 필요 없게 한다.
    proxy: {
      '/ollama': {
        target: 'http://127.0.0.1:11434',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/ollama/, ''),
        // Origin이 비면 Ollama는 CORS 요청으로 보지 않는다
        headers: { origin: '' },
      },
    },
  },
  // _archive(보관한 옛 저장·옛 시스템 테스트)는 실행하지 않는다
  // 수천 틱을 돌리는 sim 테스트가 다른 작업과 같이 돌 때 기본 5초를 넘는다(단독 2초 안팎)
  test: { testTimeout: 20_000, include: ['tests/**/*.test.ts'], exclude: [...configDefaults.exclude, '**/_archive/**'] },
});
