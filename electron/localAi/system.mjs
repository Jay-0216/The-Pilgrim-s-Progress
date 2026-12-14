// 실제 IO(메인 프로세스 전용): 사양 읽기, Ollama 찾기·시작, 서명 확인, 설치 프로그램 실행, 파일 쓰기.
// 실행하는 프로그램과 인자는 전부 여기 고정돼 있다. 렌더러 입력은 이 파일에 닿지 않는다.
import os from 'node:os';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';

const SYSTEM_ROOT = process.env.SystemRoot || 'C:\\Windows';
const POWERSHELL = path.join(SYSTEM_ROOT, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const LOCAL_APP_DATA = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
/** Ollama 기본 설치 위치(공식 설치 프로그램 DefaultDirName={localappdata}\Programs\Ollama) */
const OLLAMA_DIR = path.join(LOCAL_APP_DATA, 'Programs', 'Ollama');

/** 고정 PowerShell 스크립트 실행. 값은 환경 변수로만 넘긴다(명령 문자열에 끼워 넣지 않음) */
function powershell(script, env = {}, timeoutMs = 15_000) {
  return new Promise((resolve, reject) => {
    execFile(
      POWERSHELL,
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      { env: { ...process.env, ...env }, timeout: timeoutMs, windowsHide: true, maxBuffer: 1024 * 1024 },
      (err, stdout) => (err ? reject(err) : resolve(String(stdout))),
    );
  });
}

// 디스플레이 어댑터 클래스 레지스트리: 64비트 메모리 크기(qwMemorySize)가 있어 4GB 넘는 VRAM도 읽힌다
const GPU_SCRIPT = `$ErrorActionPreference='SilentlyContinue'
$k='HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}\\0*'
@(Get-ItemProperty $k | Where-Object { $_.DriverDesc } | ForEach-Object { [pscustomobject]@{ name = [string]$_.DriverDesc; vram = $_.'HardwareInformation.qwMemorySize' } }) | ConvertTo-Json -Compress`;

export async function readGpus() {
  try {
    const out = (await powershell(GPU_SCRIPT)).trim();
    if (!out) return [];
    const list = [JSON.parse(out)].flat();
    return list
      .filter((g) => g && typeof g.name === 'string' && !/basic display|remote|virtual/i.test(g.name))
      .map((g) => ({ name: g.name.slice(0, 80), vramBytes: Number.isFinite(Number(g.vram)) && Number(g.vram) > 0 ? Number(g.vram) : null }));
  } catch {
    return [];
  }
}

export async function getSpecs() {
  let freeDiskBytes = null;
  try {
    // 설치(%LOCALAPPDATA%)와 모델(%USERPROFILE%\.ollama)이 보통 같은 드라이브
    const st = await fsp.statfs(LOCAL_APP_DATA);
    freeDiskBytes = Number(st.bavail) * Number(st.bsize);
  } catch {
    /* 못 읽음 */
  }
  const m = /^10\.0\.(\d+)/.exec(os.release());
  return { ramBytes: os.totalmem(), freeDiskBytes, gpus: await readGpus(), winBuild: m ? Number(m[1]) : null };
}

export async function findOllama() {
  const appExe = path.join(OLLAMA_DIR, 'ollama app.exe');
  const serverExe = path.join(OLLAMA_DIR, 'ollama.exe');
  const has = (p) => fs.existsSync(p);
  if (!has(appExe) && !has(serverExe)) return null;
  return { appExe: has(appExe) ? appExe : undefined, serverExe: has(serverExe) ? serverExe : undefined };
}

const SIG_SCRIPT = `$s = Get-AuthenticodeSignature -LiteralPath $env:BO_SIG_FILE
[pscustomobject]@{ status = [string]$s.Status; subject = [string]$s.SignerCertificate.Subject } | ConvertTo-Json -Compress`;

/** Windows Authenticode 서명 읽기 */
export async function readSignature(file) {
  const out = await powershell(SIG_SCRIPT, { BO_SIG_FILE: file }, 30_000);
  const v = JSON.parse(out.trim());
  return { status: String(v.status ?? ''), subject: String(v.subject ?? '') };
}

/**
 * 공식 설치 프로그램(Inno Setup) 실행. /SILENT: 진행 창만 보이고 질문 없이 기본 위치(사용자 폴더, 관리자 권한 불필요)에 설치.
 * Windows가 사용자 계정 컨트롤을 띄우면 그 확인은 플레이어가 직접 한다.
 */
export function runInstaller(file) {
  return new Promise((resolve, reject) => {
    const child = spawn(file, ['/SILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/SP-'], { windowsHide: false, stdio: 'ignore' });
    child.once('error', reject);
    child.once('exit', (code) => resolve(code ?? -1));
  });
}

/** 설치된 Ollama 시작(트레이 앱이 서버를 띄운다. 없으면 서버만). 게임과 분리해서 계속 돈다 */
export function startOllama(exe) {
  const [file, args] = exe.appExe ? [exe.appExe, []] : [exe.serverExe, ['serve']];
  const child = spawn(file, args, { detached: true, stdio: 'ignore', windowsHide: true });
  child.on('error', () => {});
  child.unref();
}

export function realFiles() {
  return {
    write(p) {
      const out = fs.createWriteStream(p);
      const failed = new Promise((_, reject) => out.once('error', reject));
      failed.catch(() => {});
      return {
        write: (chunk) => Promise.race([new Promise((r) => (out.write(chunk) ? r() : out.once('drain', r))), failed]),
        close: () => new Promise((r) => out.end(r)),
      };
    },
    rename: (a, b) => fsp.rename(a, b),
    remove: (p) => fsp.rm(p, { force: true }),
    exists: async (p) => fs.existsSync(p),
  };
}

/** 실제 deps. downloadDir는 앱 임시 폴더 아래, choiceFile은 플레이어가 고른 모델(앱 데이터 폴더의 JSON) */
export async function realDeps(downloadDir, log, choiceFile) {
  await fsp.mkdir(downloadDir, { recursive: true });
  return {
    loadChoice: async () => {
      if (!choiceFile) return null;
      const v = JSON.parse(await fsp.readFile(choiceFile, 'utf8'));
      return typeof v?.model === 'string' ? v.model : null;
    },
    saveChoice: async (model) => {
      if (choiceFile) await fsp.writeFile(choiceFile, JSON.stringify({ model }), 'utf8');
    },
    fetch: (url, init) => fetch(url, init),
    getSpecs,
    findOllama,
    readSignature,
    runInstaller,
    startOllama,
    files: realFiles(),
    downloadDir,
    log,
  };
}
