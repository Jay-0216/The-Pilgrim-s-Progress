import type { GameContent } from '../content/types';
import { DROWSE_SLEPT_FLAG } from '../systems/drowse';
import { BODY_POSES, CAMERA_MID, CAMERA_PLAYER, CINEMATICS, FX_NAMES, HERO_SPEAKER, MUSIC_KEYS, type CutsceneAction, type CutsceneActionType, type StoryCondition } from './types';

const DIRS = ['down', 'left', 'right', 'up'];
const TRIGGERS = ['auto', 'enter', 'talk', 'meet', 'use'];
const SKILLS = ['dash', 'counter'];
const MAX_MS = 60_000;
/** 이 파일 밖(시스템 코드)에서 켜는 플래그: 마법의 땅에서 잠들면(src/sim/systems/drowse.ts) */
export const EXTERNAL_FLAGS: readonly string[] = [DROWSE_SLEPT_FLAG];

type FieldKind =
  | 'npc' | 'place' | 'stage' | 'flag' | 'speaker' | 'text' | 'dir' | 'ms' | 'bool' | 'cinematic' | 'fadeTo'
  | 'choiceBody' | 'item' | 'count' | 'skill' | 'monster' | 'tag' | 'event' | 'fx' | 'holdPlace' | 'focus' | 'label' | 'music' | 'who' | 'pose' | 'codex';

/** 액션별 허용 필드(필수는 !). 이 표가 곧 화이트리스트다 */
const ACTION_FIELDS: Record<CutsceneActionType, Record<string, FieldKind>> = {
  say: { 'speaker!': 'speaker', 'text!': 'text' },
  narrate: { 'text!': 'text' },
  npc_move: { 'npc!': 'npc', 'to!': 'place', wait: 'bool' },
  npc_face: { 'npc!': 'npc', 'dir!': 'dir' },
  npc_warp: { 'npc!': 'npc', 'to!': 'place', dir: 'dir' },
  player_warp: { 'to!': 'place', dir: 'dir' },
  player_face: { 'dir!': 'dir' },
  fade: { 'to!': 'fadeTo', 'ms!': 'ms' },
  wait: { 'ms!': 'ms' },
  set_flag: { 'flag!': 'flag', value: 'bool' },
  set_stage: { 'stage!': 'stage' },
  ask_name: {},
  play: { 'id!': 'cinematic' },
  music: { 'key!': 'music' },
  give_item: { 'item!': 'item', 'count!': 'count' },
  take_item: { 'item!': 'item', 'count!': 'count' },
  unlock_skill: { 'skill!': 'skill' },
  spawn: { 'monster!': 'monster', 'place!': 'place', 'tag!': 'tag' },
  despawn: { 'tag!': 'tag' },
  name_card: { 'name!': 'label', 'title!': 'label', 'ms!': 'ms' },
  heal: {},
  hold: { 'npc!': 'npc', 'place!': 'holdPlace' },
  release: { npc: 'npc' },
  run: { 'event!': 'event' },
  fx: { 'name!': 'fx', 'ms!': 'ms' },
  pose: { 'who!': 'who', 'pose!': 'pose' },
  camera: { 'to!': 'focus', 'ms!': 'ms' },
  choice: { 'question!': 'choiceBody', 'options!': 'choiceBody' },
  codex: { 'id!': 'codex' },
};

const WHEN_FIELDS = ['stage', 'stageAtLeast', 'stageBefore', 'flag', 'noFlag', 'flags', 'codexAll'];
const TRIGGER_FIELDS = ['on', 'place', 'radius', 'npc', 'item', 'lacksItem', 'hasItem', 'stage', 'stageAtLeast', 'stageBefore', 'flag', 'noFlag', 'flags', 'codexAll'];
const EVENT_FIELDS = ['id', 'priority', 'repeat', 'trigger', 'actions', 'music'];

/**
 * 스토리 콘텐츠 검증. JSON에서 오므로 형태·참조를 모두 본다. 빈 배열이면 통과.
 * NPC 대사의 stage/flag 조건도 여기서 같이 본다(스토리 단계 목록이 필요하므로).
 */
export function validateStory(content: GameContent): string[] {
  const story = content.story;
  if (!story) return [];
  const errors: string[] = [];
  const stages = new Set(story.stages);
  if (story.stages.length === 0) errors.push('stages: 비어 있음');
  if (stages.size !== story.stages.length) errors.push('stages: 중복');

  // 켜는 플래그 모음(조건이 켜지지 않는 플래그를 보면 실수)
  const setFlags = new Set<string>();
  for (const e of Object.values(story.events))
    for (const a of e.actions) {
      if (a?.type === 'set_flag') setFlags.add(a.flag);
      if (a?.type === 'codex') setFlags.add(`codex_${a.id}`);
      // 무리를 다 쓰러뜨리면 cleared_<tag>(src/sim/systems/encounter.ts)
      if (a?.type === 'spawn') setFlags.add(`cleared_${a.tag}`);
      // 대답 고르기가 켜는 플래그
      if (a?.type === 'choice' && Array.isArray(a.options)) for (const o of a.options) if (typeof o?.flag === 'string') setFlags.add(o.flag);
    }
  for (const f of EXTERNAL_FLAGS) setFlags.add(f);

  const checkCondition = (where: string, c: StoryCondition | undefined) => {
    if (!c) return;
    for (const k of ['stage', 'stageAtLeast', 'stageBefore'] as const) {
      const v = c[k];
      if (v !== undefined && !stages.has(v)) errors.push(`${where}: 없는 단계 ${v}`);
    }
    for (const k of ['flag', 'noFlag'] as const) {
      const v = c[k];
      if (v !== undefined && !setFlags.has(v)) errors.push(`${where}: 켜지지 않는 플래그 ${v}`);
    }
    if (c.flags !== undefined) {
      if (!Array.isArray(c.flags) || c.flags.length === 0) errors.push(`${where}: flags는 비지 않은 배열`);
      else for (const f of c.flags) if (!setFlags.has(f)) errors.push(`${where}: 켜지지 않는 플래그 ${f}`);
    }
  };

  for (const [map, m] of Object.entries(content.maps))
    for (const w of m.warps) if (w.need && !setFlags.has(w.need)) errors.push(`맵 ${map} 문 (${w.x},${w.y}): 켜지지 않는 플래그 ${w.need}`);

  for (const [key, e] of Object.entries(story.events)) {
    const at = `event ${key}`;
    if (e.id !== key) errors.push(`${at}: id가 키와 다름`);
    for (const k of Object.keys(e)) if (!EVENT_FIELDS.includes(k)) errors.push(`${at}: 모르는 필드 ${k}`);
    if (e.music !== undefined && !(MUSIC_KEYS as readonly string[]).includes(e.music)) errors.push(`${at}: 모르는 음악 키 ${String(e.music)}`);
    const t = e.trigger;
    if (!t || !TRIGGERS.includes(t.on)) errors.push(`${at}: 모르는 트리거`);
    else {
      for (const k of Object.keys(t)) if (!TRIGGER_FIELDS.includes(k)) errors.push(`${at}.trigger: 모르는 필드 ${k}`);
      if (t.on === 'talk' && (!t.npc || !content.npcs[t.npc])) errors.push(`${at}: talk 트리거에 NPC가 없음`);
      if (t.on === 'meet' && (!t.npc || !content.companions?.meet[t.npc])) errors.push(`${at}: meet 트리거의 NPC가 companions.meet에 없음`);
      if (t.on === 'enter' && (!t.place || !content.places[t.place])) errors.push(`${at}: enter 트리거에 장소가 없음`);
      if (t.radius !== undefined && !(t.radius > 0 && t.radius <= 10)) errors.push(`${at}: radius는 0~10`);
      if (t.lacksItem !== undefined && !content.items[t.lacksItem]) errors.push(`${at}: 없는 아이템 ${t.lacksItem}`);
      if (t.hasItem !== undefined && !content.items[t.hasItem]) errors.push(`${at}: 없는 아이템 ${t.hasItem}`);
      if (e.repeat && t.on !== 'use' && t.on !== 'talk') errors.push(`${at}: repeat는 use·talk 트리거만`);
      if (t.on === 'use' && (!t.item || !content.items[t.item]?.usable)) errors.push(`${at}: use 트리거의 물건이 없거나 쓰는 물건(usable)이 아님`);
      if (t.on === 'use' && t.place !== undefined && !content.places[t.place]) errors.push(`${at}: use 트리거 장소가 없음`);
      checkCondition(at, t);
    }
    if (!Array.isArray(e.actions) || e.actions.length === 0) errors.push(`${at}: 액션이 없음`);
    else e.actions.forEach((a, i) => checkAction(`${at}[${i}]`, a, content, stages, errors, (w, c) => checkCondition(w, c)));
  }

  for (const npc of Object.values(content.npcs)) {
    for (const entry of npc.entries) checkCondition(`npc ${npc.id} → ${entry.node}`, entry.when);
    for (const [nodeId, node] of Object.entries(npc.nodes)) for (const c of node.choices ?? []) checkCondition(`npc ${npc.id} ${nodeId}.${c.id}`, c.when);
    if (npc.afterTalk) checkCondition(`npc ${npc.id} afterTalk`, npc.afterTalk.when);
  }
  for (const [id, sp] of Object.entries(story.speakers ?? {})) {
    if (content.npcs[id] || id === HERO_SPEAKER) errors.push(`speaker ${id}: NPC·주인공과 겹침`);
    if (!sp.name?.trim() || !/^#[0-9a-f]{6}$/i.test(sp.color ?? '')) errors.push(`speaker ${id}: 이름·색(#rrggbb)`);
  }
  return errors;
}

/** 맵 스폰의 단계 조건(after)이 스토리 단계에 있는지. 게임 콘텐츠 전용(시스템 테스트는 시험용 단계를 쓴다) */
export function validateSpawnStages(content: GameContent): string[] {
  const stages = new Set(content.story?.stages ?? []);
  const errors: string[] = [];
  for (const [map, def] of Object.entries(content.maps))
    for (const sp of def.spawns ?? []) if (sp.after !== undefined && !stages.has(sp.after)) errors.push(`map ${map} spawn ${sp.monster}: 없는 단계 ${sp.after}`);
  return errors;
}

function checkAction(at: string, a: CutsceneAction, content: GameContent, stages: Set<string>, errors: string[], checkWhen: (where: string, c: StoryCondition | undefined) => void): void {
  const fields = a && typeof a === 'object' ? ACTION_FIELDS[a.type as CutsceneActionType] : undefined;
  if (!fields) return void errors.push(`${at}: 허용되지 않은 액션 ${String((a as { type?: unknown })?.type)}`);
  const known = new Map(Object.entries(fields).map(([k, kind]) => [k.replace('!', ''), { kind, required: k.endsWith('!') }]));
  const rec = a as unknown as Record<string, unknown>;
  for (const k of Object.keys(rec)) if (k !== 'type' && k !== 'when' && !known.has(k)) errors.push(`${at}: 모르는 필드 ${k}`);
  if (rec.when !== undefined) {
    const w = rec.when;
    if (typeof w !== 'object' || w === null || Array.isArray(w)) errors.push(`${at}.when: 조건 객체`);
    else {
      for (const k of Object.keys(w)) if (!WHEN_FIELDS.includes(k)) errors.push(`${at}.when: 모르는 필드 ${k}`);
      checkWhen(`${at}.when`, w as StoryCondition);
    }
  }
  if (a.type === 'choice') checkChoice(at, a, content, errors);
  for (const [k, { kind, required }] of known) {
    const v = rec[k];
    if (v === undefined) {
      if (required) errors.push(`${at}: ${k} 필요`);
      continue;
    }
    const bad = (why: string) => errors.push(`${at}.${k}: ${why}`);
    switch (kind) {
      case 'choiceBody':
        break; // 질문·대답은 checkChoice가 본다
      case 'npc':
        if (typeof v !== 'string' || !content.npcs[v]) bad(`없는 NPC ${String(v)}`);
        break;
      case 'place':
        if (typeof v !== 'string' || !content.places[v]) bad(`없는 장소 ${String(v)}`);
        break;
      case 'stage':
        if (typeof v !== 'string' || !stages.has(v)) bad(`없는 단계 ${String(v)}`);
        break;
      case 'flag':
        if (typeof v !== 'string' || !/^[a-z0-9_]+$/.test(v)) bad('플래그는 영문 소문자·숫자·_');
        break;
      case 'speaker':
        if (typeof v !== 'string' || (v !== HERO_SPEAKER && !content.npcs[v] && !content.story?.speakers?.[v])) bad(`모르는 화자 ${String(v)}`);
        break;
      case 'item':
        if (typeof v !== 'string' || !content.items[v]) bad(`없는 아이템 ${String(v)}`);
        break;
      case 'count':
        if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > 99) bad('0~99 정수');
        break;
      case 'skill':
        if (typeof v !== 'string' || !SKILLS.includes(v)) bad('dash/counter');
        break;
      case 'monster':
        if (typeof v !== 'string' || !content.monsters?.[v]) bad(`없는 몬스터 ${String(v)}`);
        break;
      case 'tag':
        if (typeof v !== 'string' || !/^[a-z0-9_]+$/.test(v)) bad('tag는 영문 소문자·숫자·_');
        break;
      case 'event':
        if (typeof v !== 'string' || !content.story?.events[v]) bad(`없는 이벤트 ${String(v)}`);
        break;
      case 'fx':
        if (typeof v !== 'string' || !(FX_NAMES as readonly string[]).includes(v)) bad(`없는 연출 ${String(v)}`);
        break;
      case 'who':
        if (typeof v !== 'string' || (v !== 'hero' && !content.npcs[v])) bad(`없는 인물 ${String(v)}(NPC id 또는 hero)`);
        break;
      case 'pose':
        if (typeof v !== 'string' || (v !== 'stand' && !(BODY_POSES as readonly string[]).includes(v))) bad(`없는 자세 ${String(v)}`);
        break;
      case 'holdPlace':
        if (typeof v !== 'string' || (v !== '@here' && !content.places[v])) bad(`없는 장소 ${String(v)}`);
        break;
      case 'focus':
        if (typeof v !== 'string' || (v !== CAMERA_PLAYER && !content.places[v.startsWith(CAMERA_MID) ? v.slice(CAMERA_MID.length) : v])) bad(`없는 장소 ${String(v)}`);
        break;
      case 'label':
        if (typeof v !== 'string' || !v.trim() || v.length > 40) bad('1~40자');
        break;
      case 'text':
        if (typeof v !== 'string' || !v.trim() || v.length > 200) bad('대사는 1~200자');
        break;
      case 'dir':
        if (typeof v !== 'string' || !DIRS.includes(v)) bad('방향은 down/left/right/up');
        break;
      case 'ms':
        if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > MAX_MS) bad(`0~${MAX_MS} 정수`);
        break;
      case 'bool':
        if (typeof v !== 'boolean') bad('true/false');
        break;
      case 'cinematic':
        if (typeof v !== 'string' || !(CINEMATICS as readonly string[]).includes(v)) bad(`없는 연출 ${String(v)}`);
        break;
      case 'fadeTo':
        if (v !== 'black' && v !== 'clear') bad('black/clear');
        break;
      case 'music':
        if (typeof v !== 'string' || !(MUSIC_KEYS as readonly string[]).includes(v)) bad(`없는 음악 ${String(v)}`);
        break;
      case 'codex':
        if (typeof v !== 'string' || !content.codex?.[v]) bad(`없는 도감 항목 ${String(v)}`);
        break;
    }
  }
}

/** 대답 고르기 검증: 질문 1~200자, 대답 2~3개(글 1~40자), 반응 대사 0~6줄, 플래그 */
function checkChoice(at: string, a: Extract<CutsceneAction, { type: 'choice' }>, content: GameContent, errors: string[]): void {
  const q = a.question;
  if (typeof q !== 'string' || !q.trim() || q.length > 200) errors.push(`${at}.question: 1~200자`);
  if (!Array.isArray(a.options) || a.options.length < 2 || a.options.length > 3) return void errors.push(`${at}.options: 대답은 2~3개`);
  const flags = new Set<string>();
  a.options.forEach((o, i) => {
    const w = `${at}.options[${i}]`;
    for (const k of Object.keys(o ?? {})) if (!['text', 'flag', 'reply'].includes(k)) errors.push(`${w}: 모르는 필드 ${k}`);
    if (typeof o?.text !== 'string' || !o.text.trim() || o.text.length > 40) errors.push(`${w}.text: 1~40자`);
    if (o?.flag !== undefined) {
      if (typeof o.flag !== 'string' || !/^[a-z0-9_]+$/.test(o.flag)) errors.push(`${w}.flag: 영문 소문자·숫자·_`);
      else if (flags.has(o.flag)) errors.push(`${w}.flag: 대답끼리 플래그가 겹침`);
      else flags.add(o.flag);
    }
    if (!Array.isArray(o?.reply) || o.reply.length > 6) return void errors.push(`${w}.reply: 0~6줄 배열`);
    o.reply.forEach((r, j) => {
      const sp = r?.speaker;
      if (typeof sp !== 'string' || (sp !== HERO_SPEAKER && !content.npcs[sp] && !content.story?.speakers?.[sp])) errors.push(`${w}.reply[${j}].speaker: 모르는 화자 ${String(sp)}`);
      if (typeof r?.text !== 'string' || !r.text.trim() || r.text.length > 200) errors.push(`${w}.reply[${j}].text: 1~200자`);
    });
  });
}
