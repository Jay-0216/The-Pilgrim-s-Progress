import Phaser from 'phaser';
import { createWorld, step } from '../../sim/core/step';
import type { Command, Direction, WorldState } from '../../sim/core/types';
import { GAME_CONTENT as CONTENT, GAME_MAPS as TILED_MAPS } from '../../content';
import { newlyOpened } from '../ui/codexView';
import { BossHud } from '../combat/bossHud';
import { runFixedSteps, TICK_MS } from '../loop';
import { interpolateWorld } from '../interp';
import { RUN_SPEED_MULTIPLIER } from '../../sim/systems/movement';
import { createDialogueUi, type DialogueUi } from '../ui/dialogueBox';
import { dialogueView, nearestTalkable } from '../ui/view';
import type { SaveController } from '../saveController';
import { createStoryPresenter, type StoryPresenter } from '../story/storyPresenter';
import { StoryStage } from '../story/storyStage';
import { createGameDialogueService } from '../../ai/config';
import { createFreeTalk } from '../freeTalk';
import type { CombatAction, CombatEvent } from '../../sim/systems/combatTypes';
import { CombatView, preloadCombat } from '../combat/combatView';
import { CombatHud } from '../combat/combatHud';
import { preloadFoodIcons, preloadLootIcons } from '../combat/foodSlotView';
import { quickFoodView } from '../ui/quickFoodView';
import { bindCombatKeys, bindCombatPointer, type Aim } from '../combat/input';
import { AimView } from '../combat/aimView';
import { TimeFeel } from '../combat/feel';
import { combatMessage } from '../combat/messages';
import { BagController } from '../bagController';
import { WorldFx } from '../fx/worldFx';
import { TAG_LIFT, tagCovers } from '../fx/nameTagLayout';
import { pickAction } from '../ui/interactView';
import { ActionFx } from '../actionFx';
import { assetUrl } from '../assetUrl';
import { AvatarArt, PlayerAvatar, preloadAvatar } from '../avatar/avatarArt';
import { HeldKeys, isAction, setCombatKeyLock, typing } from '../input/keys';
import { getSettings, onSettings } from '../settings/runtime';
import { GameAudio } from '../audio/gameAudio';
import { CharacterPoses } from '../characterPose';
import { ACT_CELL } from '../motion';
import { ActionMotions, motionsOf } from '../actionMotion';
import { bodyPoseOf } from '../../sim/systems/bodyPose';
import { Darkness } from '../darkness';
import { DrowseHud } from '../ui/drowseHud';

export const PLAYER_ID = 'p1';
const DIR_ROW: Record<Direction, number> = { down: 0, left: 1, right: 2, up: 3 };
const WALK_FRAME_MS = 120;
const TILE = 32;
/** 캐릭터 프레임 32x48. 발바닥(46px 지점)을 기준점으로 쓴다 */
const FRAME = { w: 32, h: 48, foot: 46 };
/** 시뮬 좌표(타일 중심)보다 발을 조금 아래에 그려 충돌 박스와 맞춘다 */
const FOOT_OFFSET = 6;
/** 지붕·나무 윗부분은 모든 캐릭터(깊이 = 타일 y) 위에 그린다 */
const DEPTH = { ground: -20, deco: -10, overhead: 5_000, dark: 9_000, hud: 10_000 };
/** 주인공(char_player·char_player_sit)은 종이 인형 레이어를 합성해 만든다(src/game/avatar/) */
/** NPC 그림 시트(여러 인물이 같은 그림을 나눠 쓴다: NpcDef.look) */
const CHARACTER_KEYS = [...new Set(Object.values(CONTENT.npcs).map((n) => n.look ?? n.id))];
const lookOf = (id: string) => CONTENT.npcs[id]?.look ?? id;

/**
 * 게임 화면. 1단계(바탕 정리)라 빈 임시 맵에서 걷고, 전투·대화·가방·저장 틀만 살아 있다.
 * 천로역정의 지역·이야기·짐(burden) 같은 시스템은 다음 단계에서 붙인다.
 */
export class WorldScene extends Phaser.Scene {
  private world!: WorldState;
  private accumulator = 0;
  /** 아직 틱에 전달되지 않은 일회성 명령 */
  private queued: Command[] = [];
  private player!: Phaser.GameObjects.Sprite;
  private stage!: StoryStage;
  private darkness?: Darkness;
  private npcs: Record<string, { sprite: Phaser.GameObjects.Sprite; label: Phaser.GameObjects.Text }> = {};
  private bag!: BagController;
  private avatarTex!: PlayerAvatar;
  private ui!: DialogueUi;
  /** 누르고 있는 이동 키(설정 키맵) */
  private held!: HeldKeys;
  private unbindKeys: (() => void)[] = [];
  private walkClock = 0;
  /** 주인공 걷기 애니 시계(달리면 빨리 간다) */
  private heroWalkClock = 0;
  /** 이번 프레임에 달리기 키를 누르고 움직이는 중(애니·발소리 빠르기) */
  private running = false;
  /** 마지막 틱 직전 상태. 그리기는 prev→world 사이를 보간한다(src/game/interp.ts) */
  private prevWorld: WorldState | null = null;
  /** 없으면 저장 없이 실행(테스트·단독 실행) */
  private save: SaveController | null = null;
  private story!: StoryPresenter;
  /** 지금 그리고 있는 맵. 플레이어 맵과 다르면 페이드로 바꾼다 */
  private shownMap = '';
  private tilemap: Phaser.Tilemaps.Tilemap | null = null;
  private switchingMap = false;
  private combat!: CombatView;
  private combatHud!: CombatHud;
  private bossHud!: BossHud;
  private drowseHud!: DrowseHud;
  private feel!: TimeFeel;
  private engaged = false;
  private aim!: AimView;
  /** 마지막으로 대화·컷신 중이던 시각(Space 연타로 대사를 넘기다 끝난 직후 구르지 않게) */
  private lastTalkMs = -Infinity;
  /** 프레임 delta 누적(ms). 전투 중 판정의 시계 */
  private elapsedMs = 0;
  /** 말풍선·사물 안내 등 상호작용 연출 */
  private fx!: WorldFx;
  /** 소리 감독: 음악·환경음·효과음(src/game/audio) */
  private audioDirector = new GameAudio(PLAYER_ID, CONTENT, TILED_MAPS);
  /** 몸 자세(넘어짐·엎드림·일어나기·잠·기절) 그리기. 주인공·NPC 공용 */
  private poses!: CharacterPoses;
  /** 휘두르기·앉기 같은 동작 프레임 재생(동작 시트) */
  private motions!: ActionMotions;
  private actionFx!: ActionFx;
  /** 이번 화면 프레임의 전투 이벤트(먹기 동작) */
  private frameEvents: readonly CombatEvent[] = [];

  constructor() {
    super('WorldScene');
  }

  preload(): void {
    this.load.setPath('assets/');
    for (const key of CHARACTER_KEYS) {
      this.load.spritesheet(`char_${key}`, assetUrl(`sprites/${key}.png`), { frameWidth: FRAME.w, frameHeight: FRAME.h });
      this.load.spritesheet(`char_${key}_sit`, assetUrl(`sprites/${key}_sit.png`), { frameWidth: FRAME.w, frameHeight: FRAME.h });
      // 동작 시트: 칸 48x48, 열 = src/content/motions.json의 frames 순서, 행 = 방향
      this.load.spritesheet(`char_${key}_act`, assetUrl(`sprites/${key}_act.png`), { frameWidth: ACT_CELL, frameHeight: ACT_CELL });
    }
    preloadAvatar(this.load, CONTENT);
    this.load.image('tiles_village', assetUrl('tilesets/village.png'));
    // 맵 JSON은 번들에 들어 있으므로(시뮬도 같은 파일을 읽음) URL 대신 객체를 넘긴다
    for (const [id, tiled] of Object.entries(TILED_MAPS)) this.load.tilemapTiledJSON(`map_${id}`, tiled);
    preloadCombat(this.load);
    preloadFoodIcons(this.load, CONTENT);
    preloadLootIcons(this.load, CONTENT);
  }

  create(data?: { save?: SaveController }): void {
    this.save = data?.save ?? null;
    this.world = this.save?.initialWorld() ?? createWorld(12345, CONTENT, PLAYER_ID);
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

    const p = this.world.players[PLAYER_ID]!;
    const avatarArt = new AvatarArt(this.textures, CONTENT);
    this.avatarTex = new PlayerAvatar(this.textures, avatarArt, 'char_player', 'char_player_sit');
    this.avatarTex.update(CONTENT.avatar!.default);
    this.player = this.add.sprite(p.x * TILE, p.y * TILE, 'char_player', 0).setOrigin(0.5, FRAME.foot / FRAME.h);

    for (const def of Object.values(CONTENT.npcs)) {
      const sprite = this.add
        .sprite(0, 0, `char_${lookOf(def.id)}`, 0)
        .setOrigin(0.5, FRAME.foot / FRAME.h)
        .setInteractive({ useHandCursor: true, pixelPerfect: true });
      if (def.tint) sprite.setTint(parseInt(def.tint.slice(1), 16));
      sprite.on('pointerdown', () => this.clickNpc(def.id));
      const label = this.add
        .text(0, 0, def.name, { fontFamily: 'sans-serif', fontSize: '10px', color: '#fff', stroke: '#000', strokeThickness: 3 })
        .setOrigin(0.5, 1);
      this.npcs[def.id] = { sprite, label };
    }

    this.cameras.main.startFollow(this.player, true, 0.15, 0.15);
    this.fx = new WorldFx(this, CONTENT, PLAYER_ID);
    this.darkness = new Darkness(this, DEPTH.dark);
    this.showMap(p.map);

    // 설정의 AI 모드를 따른다(게임 중 바꾸면 바로 반영)
    const dialogueService = createGameDialogueService(getSettings().aiMode === 'local');
    this.unbindKeys.push(onSettings((st) => dialogueService.setEnabled(st.aiMode === 'local')));
    const freeTalk = createFreeTalk(dialogueService, () => this.world, CONTENT, PLAYER_ID);
    this.ui = createDialogueUi(PLAYER_ID, (c) => this.queued.push(c), freeTalk);
    // 컷신 맵 위 연출(지금은 카메라만). 흔들림·번쩍임 줄이기 설정을 따른다
    this.stage = new StoryStage({
      scene: this,
      content: CONTENT,
      reducedMotion,
      motion: () => getSettings(),
      npc: (id) => this.npcs[id],
      player: this.player,
    });
    this.story = createStoryPresenter(PLAYER_ID, CONTENT, (c) => this.queued.push(c), (fx, ms) => {
      if (fx === 'shake') {
        const k = getSettings().reduceShake ? 0.15 : reducedMotion ? 0.25 : 1;
        this.cameras.main.shake(400, 0.01 * k);
      }
      this.stage.play(fx, ms, this.world);
    });
    this.bag = new BagController(PLAYER_ID, CONTENT, {
      getWorld: () => this.world,
      queue: (c) => this.queued.push(c),
      blocked: () => this.talking() || !!this.save?.isMenuOpen(),
    });
    this.poses = new CharacterPoses(this, reducedMotion);
    this.motions = motionsOf(this);
    this.actionFx = new ActionFx(this, CONTENT, PLAYER_ID, reducedMotion);

    // 씬을 멈추거나(SHUTDOWN) 통째로 떼어 낼 때(DESTROY, 타이틀로) 모두 DOM UI·키를 정리한다
    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      setCombatKeyLock(false);
      for (const off of this.unbindKeys) off();
      this.held.destroy();
      this.story.destroy();
      this.ui.destroy();
      this.bag.destroy();
      this.fx.destroy();
      this.actionFx.destroy();
      this.bossHud.destroy();
      this.stage.destroy();
      this.save?.destroy();
    };
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, cleanup);
    this.events.once(Phaser.Scenes.Events.DESTROY, cleanup);
    this.save?.attach({
      getWorld: () => this.world,
      replaceWorld: (s) => this.replaceWorld(s),
      queue: (c) => this.queued.push(c),
      overlayOpen: () => this.bag.isOpen(),
    });

    const kb = this.input.keyboard!;
    // 키는 설정의 키맵으로 읽는다(src/game/input/keys.ts). 한 프레임 안에 누르고 뗀 입력을 잃지 않게 down 이벤트로 받는다
    this.held = new HeldKeys();
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || typing(e)) return;
      if (isAction(e, 'interact')) this.pressTalk();
      else if (isAction(e, 'pause')) this.pressPause();
    };
    window.addEventListener('keydown', onKey);
    this.unbindKeys.push(() => window.removeEventListener('keydown', onKey));

    this.combat = new CombatView(this, CONTENT, PLAYER_ID, reducedMotion);
    this.combat.look = (m, w) => this.stage?.monsterLook(m, w) ?? null;
    this.combatHud = new CombatHud(this, DEPTH.hud);
    this.bossHud = new BossHud(this, CONTENT, DEPTH.hud, reducedMotion);
    this.drowseHud = new DrowseHud(this, CONTENT, DEPTH.hud);
    this.feel = new TimeFeel({ reducedMotion, playerId: PLAYER_ID, motion: () => getSettings() });
    // Space: 대화·컷신·창에선 넘기기·확인, 그 밖(이동·전투)엔 구르기. 대사를 넘기다 끝난 직후 0.4초는 구르지 않는다
    this.unbindKeys.push(bindCombatKeys((a) => this.pressCombat(a), { spaceRoll: () => !this.blocked() && this.elapsedMs - this.lastTalkMs > 400 }));
    // 마우스: 좌클릭 공격·우클릭 돌진 베기(커서 방향). 전투하기를 켰을 때만
    this.unbindKeys.push(bindCombatPointer(this, TILE, (a, aim) => {
      if (!this.blocked() && this.world.combat.players[PLAYER_ID]?.battle) this.pressCombat(a, aim);
    }));
    this.aim = new AimView(this, DEPTH.overhead - 1);
    this.unbindKeys.push(() => this.aim.destroy());
    // 개발용: F2로 돌진 베기·반격 해금
    if (import.meta.env.DEV) kb.addKey('F2').on('down', () => this.queued.push({ type: 'dev_unlock_skills', playerId: PLAYER_ID }));
  }

  update(_time: number, delta: number): void {
    const held = this.readInput();
    const events: CombatEvent[] = [];
    const before = this.world;
    // 히트스톱·슬로우는 시뮬에 넘기는 시간만 줄인다(시뮬은 결정적으로 그대로)
    const result = runFixedSteps(this.accumulator, this.feel.scale(delta), this.queued, held, (cmds) => {
      this.prevWorld = this.world;
      this.world = step(this.world, cmds, CONTENT);
      events.push(...this.world.combat.events);
    });
    this.accumulator = result.acc;
    this.queued = result.queued;
    // 도감에 새로 오른 항목 알림
    for (const c of newlyOpened(before, this.world, CONTENT)) this.ui.toast(`도감에 올랐다: ${c.name}`);
    this.save?.observe(this.world);
    this.elapsedMs += delta;
    if (this.talking()) this.lastTalkMs = this.elapsedMs;
    this.engaged = this.world.combat.players[PLAYER_ID]?.battle ?? false;
    // 전투 중엔 전투·이동 키만. 컷신 중엔 풀어 둔다
    setCombatKeyLock(this.engaged && this.world.story.cutscene === null);
    this.frameEvents = events;
    this.draw(delta);
    this.reactCombat(events);
    this.audioDirector.update({
      world: this.world,
      events,
      ui: { bag: this.bag.isOpen(), menu: !!this.save?.isMenuOpen() },
      engaged: this.engaged,
      deltaMs: delta,
      running: this.running,
    });
  }

  /** 전투 이벤트 → 연출(타격감·화면 효과·안내 문구) */
  private reactCombat(events: CombatEvent[]): void {
    if (events.length === 0) return;
    this.combat.handle(events, this.world, this.player);
    // 보스 마무리 일격: 줌인 + 긴 슬로우
    if (this.bossHud.handle(events, this.world, this.cameras.main)) this.feel.finisher();
    const req = this.feel.react(events);
    const cam = this.cameras.main;
    if (req.shake) cam.shake(req.shake.ms, req.shake.intensity);
    if (req.flash) cam.flash(req.flash.ms, ...req.flash.color);
    for (const e of events) {
      const msg = combatMessage(e, PLAYER_ID, import.meta.env.DEV, CONTENT.items);
      if (msg) this.ui.toast(msg);
    }
  }

  /** 전투 키. 대화·메뉴·정지 중에는 무시(자유 입력 칸에 글을 쓸 때 포함) */
  private pressCombat(action: CombatAction, aim?: Aim): void {
    if (this.talking() || this.world.paused || this.save?.isMenuOpen()) return;
    this.queued.push({ type: 'combat', playerId: PLAYER_ID, action, ...(aim ? { aim } : {}) });
  }

  /** 대화·컷신·정지·가방·메뉴 중이면 맵 위 행동(구르기·공격)을 막는다 */
  private blocked(): boolean {
    return this.talking() || this.world.paused || this.bag.isOpen() || !!this.save?.isMenuOpen();
  }

  /** 불러오기·가져오기의 유일한 상태 교체 지점. 대기 중 입력은 옛 상태 기준이라 버린다 */
  private replaceWorld(state: WorldState): void {
    this.world = state;
    this.queued = [];
    this.accumulator = 0;
    this.prevWorld = null;
  }

  /** 대화·컷신 중에는 이동·말 걸기·정지 입력을 받지 않는다 */
  private talking(): boolean {
    return this.world.dialogues[PLAYER_ID] !== undefined || this.world.story.cutscene !== null;
  }

  /** 타일맵을 그 맵으로 교체하고 카메라 경계를 맞춘다. 화면보다 작은 맵은 가운데에 둔다 */
  private showMap(id: string): void {
    this.tilemap?.destroy();
    const map = this.make.tilemap({ key: `map_${id}` });
    const tiles = map.addTilesetImage('village', 'tiles_village');
    if (!tiles) throw new Error('타일셋 village를 불러오지 못함');
    for (const name of ['ground', 'deco', 'overhead'] as const) map.createLayer(name, tiles, 0, 0)?.setDepth(DEPTH[name]);
    this.tilemap = map;
    this.shownMap = id;
    this.fx.setMap(id, map);
    this.darkness?.snap(this.world, id);

    const cam = this.cameras.main;
    const w = map.width * TILE;
    const h = map.height * TILE;
    const bw = Math.max(w, cam.width);
    const bh = Math.max(h, cam.height);
    cam.setBounds((w - bw) / 2, (h - bh) / 2, bw, bh);
    const p = this.world.players[PLAYER_ID]!;
    cam.centerOn(p.x * TILE, p.y * TILE);
  }

  /** 문을 지나 맵이 바뀌면 짧게 어두워졌다가 새 맵으로 밝아진다 */
  private followPlayerMap(): void {
    const target = this.world.players[PLAYER_ID]!.map;
    if (target === this.shownMap || this.switchingMap) return;
    this.switchingMap = true;
    const cam = this.cameras.main;
    cam.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => {
      this.showMap(this.world.players[PLAYER_ID]!.map);
      cam.fadeIn(220, 0, 0, 0);
      this.switchingMap = false;
    });
    cam.fadeOut(160, 0, 0, 0);
  }

  private clickNpc(npcId: string): void {
    if (this.talking() || this.world.paused) return;
    const p = this.world.players[PLAYER_ID]!;
    const n = this.world.npcs[npcId]!;
    if (n.map !== p.map) return;
    // 범위 판정 자체는 sim이 하고, 여기서는 안내 문구만 고른다
    if (nearestTalkable({ ...this.world, npcs: { [npcId]: n } }, p.id)) {
      this.queued.push({ type: 'talk', playerId: PLAYER_ID, npcId });
    } else {
      this.ui.toast('더 가까이 가야 해');
    }
  }

  // 대화 중의 E는 대화창이 처리한다. 가까운 NPC가 우선, 없으면 사물(앉기·살펴보기). 앉아 있으면 일어나기.
  private pressTalk(): void {
    if (this.talking() || this.bag.isOpen() || this.world.paused) return;
    const action = pickAction(this.world, CONTENT, PLAYER_ID);
    if (action?.type === 'talk') this.queued.push({ type: 'talk', playerId: PLAYER_ID, npcId: action.npcId });
    else if (action?.type === 'use') this.queued.push({ type: 'use', playerId: PLAYER_ID, objectId: action.objectId });
  }

  /** P: 정지 토글 */
  private pressPause(): void {
    if (this.talking() || this.save?.isMenuOpen() || this.bag.isOpen()) return;
    this.queued.push({ type: 'set_paused', paused: !this.world.paused });
    this.ui.toast(this.world.paused ? '다시 움직여' : '정지 (P로 재개)');
  }

  /** 누르고 있는 이동 명령. 대화 중에는 없음. 달리기 키는 누르는 동안만 */
  private readInput(): Command[] {
    const k = this.held;
    this.running = false;
    if (this.talking()) return [];
    const dx = (k.isDown('right') ? 1 : 0) - (k.isDown('left') ? 1 : 0);
    const dy = (k.isDown('down') ? 1 : 0) - (k.isDown('up') ? 1 : 0);
    const run = k.isDown('run');
    this.running = run && (dx !== 0 || dy !== 0);
    return [{ type: 'move', playerId: PLAYER_ID, dx, dy, run }];
  }

  private drawCharacter(sprite: Phaser.GameObjects.Sprite, c: { x: number; y: number; dir: Direction; moving: boolean }, sitKey?: string, clock = this.walkClock): void {
    sprite.setPosition(Math.round(c.x * TILE), Math.round(c.y * TILE) + FOOT_OFFSET).setDepth(c.y);
    // 앉은 포즈는 별도 시트(4방향 1줄)
    if (sitKey) return void sprite.setTexture(sitKey, DIR_ROW[c.dir]);
    if (sprite.texture.key.endsWith('_sit')) sprite.setTexture(sprite.texture.key.slice(0, -4));
    // 동작 시트(쓰러짐·휘두르기 …)에서 돌아오면 평소 시트·원점으로
    if (sprite.texture.key.endsWith('_act')) sprite.setTexture(sprite.texture.key.slice(0, -4)).setOrigin(0.5, FRAME.foot / FRAME.h).setFlipX(false);
    const frame = c.moving ? (Math.floor(clock / WALK_FRAME_MS) % 4) + 1 : 0;
    sprite.setFrame(DIR_ROW[c.dir] * 5 + frame);
  }

  private draw(delta: number): void {
    this.walkClock += delta;
    this.heroWalkClock += delta * (this.running ? RUN_SPEED_MULTIPLIER : 1);
    this.followPlayerMap();
    const me = this.world.players[PLAYER_ID]!;
    // 위치만 직전 틱과 이번 틱 사이로 섞은 그리기용 상태(20Hz 시뮬을 화면 주사율로 부드럽게)
    const view = interpolateWorld(this.prevWorld, this.world, this.accumulator / TICK_MS);
    this.drawCharacter(this.player, view.players[PLAYER_ID]!, this.world.interact.seated[PLAYER_ID] ? 'char_player_sit' : undefined, this.heroWalkClock);
    // 페이드 중에는 이미 다음 맵 좌표라 잠깐 숨긴다
    this.player.setVisible(me.map === this.shownMap);
    this.combat.draw(view, this.shownMap, this.player, delta, this.feel.slowed);
    // 몸 자세(기절·컷신의 잠·넘어짐)
    const heroPosed = this.poses.apply(PLAYER_ID, this.player, 'char_player', bodyPoseOf(this.world, PLAYER_ID), view.players[PLAYER_ID]!.dir, delta);
    const quick = quickFoodView(this.world, CONTENT, PLAYER_ID).next;
    // 컷신·연출 중에는 전투 HUD를 숨긴다
    const pv = view.players[PLAYER_ID]!;
    const hudOn = this.engaged && this.world.story.cutscene === null;
    this.aim.update(hudOn && !this.blocked() && me.map === this.shownMap, pv.x * TILE, pv.y * TILE, delta);
    this.combatHud.update(this.world.combat.players[PLAYER_ID], { itemId: quick?.id ?? null, count: quick?.count ?? 0 }, hudOn, this.cameras.main.width, this.cameras.main.height, delta);
    this.bossHud.update(this.world, this.shownMap, this.world.story.cutscene !== null, this.cameras.main.width, this.cameras.main.height, delta);
    this.drowseHud.update(this.world, PLAYER_ID, this.world.story.cutscene !== null, this.cameras.main.width, delta);
    for (const [id, npcView] of Object.entries(this.npcs)) {
      const n = view.npcs[id]!;
      this.drawCharacter(npcView.sprite, n, undefined);
      this.poses.apply(id, npcView.sprite, `char_${lookOf(id)}`, bodyPoseOf(this.world, id, CONTENT), n.dir, delta);
      npcView.label.setPosition(npcView.sprite.x, npcView.sprite.y - TAG_LIFT).setDepth(n.y);
      const here = n.map === this.shownMap;
      npcView.sprite.setVisible(here);
      // 뒤에 선 사람을 덮는 이름표는 숨긴다
      const behind = [this.player, ...Object.values(this.npcs).filter((o) => o !== npcView && o.sprite.visible).map((o) => o.sprite)];
      npcView.label.setVisible(here && !tagCovers(npcView.sprite, behind));
    }
    // 컷신 연출이 그림을 덮어쓴다(sim 위치 그리기 뒤)
    this.stage.update(this.world, this.shownMap, delta);
    this.darkness?.update(this.world, this.shownMap, this.player.x, this.player.y, delta);

    const rect = this.game.canvas.getBoundingClientRect();
    this.ui.layout(rect);
    this.save?.layout(rect);
    this.story.layout(rect);
    this.story.update(this.world);
    const action = pickAction(this.world, CONTENT, PLAYER_ID);
    this.ui.update(dialogueView(this.world, CONTENT, PLAYER_ID), !this.world.paused && !this.talking() && action?.type === 'talk');
    const views = Object.fromEntries(Object.entries(this.npcs).map(([id, v]) => [id, { sprite: v.sprite, name: CONTENT.npcs[id]!.name }]));
    this.fx.update(this.world, { ...views, [PLAYER_ID]: { sprite: this.player, name: '나' } }, action, rect);

    this.bag.update(this.world);
    this.poses.update(delta);
    // 건네기·받기·먹기·기쁨·놀람(상태 변화를 보고 건다)
    this.actionFx.update(this.world, this.frameEvents, { [PLAYER_ID]: this.player, ...Object.fromEntries(Object.entries(this.npcs).map(([id, v]) => [id, v.sprite])) }, delta);
    // 동작 프레임 입히기(전투 뷰가 건 동작): 쓰러짐·잠 자세가 우선
    if (heroPosed) this.motions.stop(PLAYER_ID);
    else this.motions.apply(PLAYER_ID, this.player, 'char_player_act', delta);
    for (const [id, v] of Object.entries(this.npcs)) if (!bodyPoseOf(this.world, id)) this.motions.apply(id, v.sprite, `char_${lookOf(id)}_act`, delta);
  }
}
