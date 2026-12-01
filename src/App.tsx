import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import {
  AlertTriangle,
  Biohazard,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Dices,
  Circle,
  LayoutGrid,
  ExternalLink,
  Gamepad2,
  Gavel,
  MessageCircleMore,
  MoonStar,
  MessageSquareText,
  Plus,
  RotateCcw,
  ScrollText,
  Send,
  Share2,
  Skull,
  Sun,
  Target,
  Trash2,
  Users,
} from "lucide-react";
import { GameSetup } from "./GameSetup";
import { PlayerInspector } from "./PlayerInspector";
import { AdminRooms } from "./AdminRooms";
import { assessChambermaidWake } from "./chambermaid";
import {
  assessOracleResult,
  isOracleResultCompatible,
} from "./oracle";
import { CompactSelect } from "./CompactSelect";
import {
  canRegisterAsEvil,
  canRegisterAsGood,
  canRegisterAsRole,
  getChefResultOptions,
  getNearestPlayersByTeam,
  getPossibleEvilCounts,
} from "./registration";
import {
  barberDeathNotePrefix,
  hasActiveVigormortisRetainedAbility,
  getNightActions,
  grandmotherGrandchildNotePrefix,
  getPlayerVisibleRoleId,
  getRole,
  getScriptRoles,
  nodashiiPoisonNotePrefix,
  vigormortisRetainedAbilityNoteId,
  scripts,
} from "./data";
import { DemonBluffMessage } from "./DemonBluffMessage";
import {
  buildDemonBluffMessage,
  getDemonBluffSignature,
  parseDemonBluffMessage,
} from "./demonBluffs";
import { HostRoomPanel } from "./HostRoomPanel";
import { HostPrivateChats } from "./HostPrivateChats";
import {
  buildPhilosopherAbilityMessage,
  buildPhilosopherFailedAbilityMessage,
  clearPhilosopherAbility,
  getPhilosopherAbilityRoleId,
  getPhilosopherAbilityState,
  getPhilosopherDrunkNotes,
  reconcilePhilosopherDrunkenness,
  setPhilosopherAbility,
} from "./philosopher";
import {
  parsePlayerNotes,
  serializePlayerNotes,
  type PlayerNoteEntry,
} from "./playerNotes";
import { PlayerRoom } from "./PlayerRoom";
import {
  loadPlayerSimulationConsole,
  setRoomSimulation,
  simulateDayPrivateMessage,
  simulateNomination,
  simulatePlayerMessage,
  simulateVote,
} from "./player-simulation";
import {
  getPlayerMessageDisplayBody,
  parsePlayerSkillChoiceMessage,
} from "./playerSkillChoices";
import { RoleIcon } from "./RoleIcon";
import {
  getDevilsAdvocateProtectedPlayerIds,
  getExecutionLeader as getRulesExecutionLeader,
  getInformationResultCompliance,
  getPreviousRoleTargetPlayerId,
  getTeaLadyProtectionSources,
  isVortoxActive,
} from "./ramsayStreetRules";
import { getRoleDetailsUrl } from "./roleDetails";
import { distributeRoles } from "./roleDistribution";
import {
  buildRoleSkillMessage,
  getNightMessageDisplayBody,
  getRoleSkillMessage,
} from "./roleSkillMessages";
import {
  activeRoomStorageKey,
  buildRoomUrl,
  closeRoom,
  closeNomination,
  createRoom,
  findRoomByCode,
  finalizeExecution,
  getRoomDayResolutions,
  getRoomDayPrivateMessages,
  getRoomDayPrivateThreads,
  getRoomNightMessages,
  getRoomNominations,
  getRoomPlayerMessages,
  getRoomPlayers,
  getRoomVotes,
  loadHostRoom,
  resetRoom,
  revokeClaim,
  sendNightMessage,
  syncRoom,
  type DayResolution,
  type DayPrivateMessage,
  type DayPrivateThread,
  type DayVote,
  type NightMessage,
  type Nomination,
  type PlayerMessage,
  type PublicRoomPlayer,
  type SharedRoom,
} from "./room";
import {
  buildShareUrl,
  getSharedState,
  loadState,
} from "./storage";
import { formatSeat } from "./seat";
import {
  getDeathTriggeredAbilityNotice,
  getTroubleBrewingSkill,
  ravenkeeperDeathNotice,
  triggeredAbilityNotices,
} from "./troubleBrewingSkills";
import { ensureAnonymousSession, supabase } from "./supabase";
import { HostVotingPanel } from "./VotingPanels";
import type {
  GameState,
  Phase,
  Player,
  RoleDefinition,
  TabId,
  Team,
} from "./types";

const tabs: { id: TabId; label: string; icon: typeof BookOpen }[] = [
  { id: "grimoire", label: "魔典", icon: BookOpen },
  { id: "day", label: "白天议事", icon: Sun },
  { id: "night", label: "夜晚行动", icon: MoonStar },
  { id: "messages", label: "玩家消息", icon: MessageSquareText },
  { id: "script", label: "剧本角色", icon: ScrollText },
  { id: "simulation", label: "玩家模拟", icon: Gamepad2 },
];

const PlayerSimulationConsole = lazy(loadPlayerSimulationConsole);

type DayWorkspaceView = "private-chats" | "voting" | "abilities";

const teamLabels: Record<Team, string> = {
  镇民: "townsfolk",
  外来者: "outsider",
  爪牙: "minion",
  恶魔: "demon",
};

const makeId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `player-${Date.now()}-${Math.random().toString(16).slice(2)}`;

const fortuneTellerRedHerringNoteId =
  "system:fortune-teller-red-herring";
const fortuneTellerRedHerringNoteBody =
  "占卜师宿敌：在占卜师能力中始终被视为恶魔";

const isFortuneTellerRedHerring = (player: Player) =>
  parsePlayerNotes(player.notes).some(
    (note) => note.id === fortuneTellerRedHerringNoteId,
  );

const setFortuneTellerRedHerring = (
  players: Player[],
  playerId: string,
  stageLabel: string,
) =>
  players.map((player) => {
    const notes = parsePlayerNotes(player.notes);
    const existingMarker = notes.find(
      (note) => note.id === fortuneTellerRedHerringNoteId,
    );
    const remainingNotes = notes.filter(
      (note) => note.id !== fortuneTellerRedHerringNoteId,
    );
    if (player.id !== playerId) {
      return {
        ...player,
        notes: serializePlayerNotes(remainingNotes),
      };
    }
    return {
      ...player,
      notes: serializePlayerNotes([
        {
          id: fortuneTellerRedHerringNoteId,
          body: fortuneTellerRedHerringNoteBody,
          createdAt: existingMarker?.createdAt ?? new Date().toISOString(),
          stage: existingMarker?.stage ?? stageLabel,
        },
        ...remainingNotes,
      ]),
    };
  });

const roleStateNotePrefix = "system:role-state:";
const minstrelDrunkNotePrefix = "system:minstrel-drunk:";

const isPlayerRoleStateNote = (note: PlayerNoteEntry, roleId: string) => {
  const roleNoteId = roleStateNotePrefix + roleId;
  return note.id === roleNoteId || note.id.startsWith(`${roleNoteId}:`);
};

const getPlayerRoleStateHistory = (
  player: Player,
  roleId = player.roleId,
) =>
  parsePlayerNotes(player.notes)
    .filter((note) => isPlayerRoleStateNote(note, roleId))
    .sort((left, right) => {
      const leftTime = left.createdAt ? new Date(left.createdAt).getTime() : 0;
      const rightTime = right.createdAt ? new Date(right.createdAt).getTime() : 0;
      return leftTime - rightTime;
    });

const getPlayerRoleState = (player: Player, roleId = player.roleId) =>
  getPlayerRoleStateHistory(player, roleId).at(-1) ?? null;

type NightStatusMark = {
  key: string;
  label: string;
  kind: "attacked" | "dead" | "poisoned" | "drunk" | "protected";
};

const nightStatusSeatPattern = /(\d+)\s*号/g;

const extractSeatNumbers = (text: string) =>
  Array.from(text.matchAll(nightStatusSeatPattern), (match) =>
    Number(match[1]),
  ).filter((seat) => Number.isFinite(seat) && seat > 0);

const collectNightStatusFromText = (
  text: string,
  marks: Set<NightStatusMark["kind"]>,
) => {
  if (/中毒|被毒|下毒/.test(text)) marks.add("poisoned");
  if (/醉酒|喝醉|醉了/.test(text)) marks.add("drunk");
  if (/保护|被护|免受恶魔/.test(text)) marks.add("protected");
};

const getNightStatusMarksForPlayers = (
  players: Player[],
  nightMessages: NightMessage[],
  round: number,
) => {
  const byPlayerId = new Map<string, NightStatusMark[]>();
  const bySeat = new Map<number, Player>();
  const playersById = new Map<string, Player>();
  for (const player of players) {
    bySeat.set(player.seat, player);
    playersById.set(player.id, player);
  }

  const markSets = new Map<string, Set<NightStatusMark["kind"]>>();
  const ensureMarks = (playerId: string) => {
    let marks = markSets.get(playerId);
    if (!marks) {
      marks = new Set();
      markSets.set(playerId, marks);
    }
    return marks;
  };

  const markSeats = (seats: number[], kind: NightStatusMark["kind"]) => {
    for (const seat of seats) {
      const player = bySeat.get(seat);
      if (player) ensureMarks(player.id).add(kind);
    }
  };

  for (const player of players) {
    const marks = ensureMarks(player.id);
    if (!player.alive) marks.add("dead");

    for (const note of parsePlayerNotes(player.notes)) {
      // 系统角色状态追踪（如士兵“中毒或醉酒 · 能力失效”）会直接写在本人 notes 上，应识别；
      // 已勾销备注不参与展示。
      if (note.resolved) continue;
      if (
        (note.id.startsWith(roleStateNotePrefix) ||
          note.id.startsWith(minstrelDrunkNotePrefix)) &&
        note.stage &&
        note.stage !== getGameStageLabel("夜晚", round)
      ) {
        continue;
      }
      if (note.id.startsWith(nodashiiPoisonNotePrefix)) continue;
      if (note.id.startsWith(`${roleStateNotePrefix}minstrel`)) continue;
      collectNightStatusFromText(note.body, marks);
    }
  }

  const skillMessages = [...nightMessages]
    .filter((message) => getRoleSkillMessage(message.body))
    .sort(
      (left, right) =>
        new Date(right.created_at).getTime() -
        new Date(left.created_at).getTime(),
    );

  const latestPoisonSeatsBySource = new Map<string, number[]>();
  const latestProtectSeatsBySource = new Map<string, number[]>();
  const nodashiiPoisonTargetsBySource = new Map<string, string[]>();

  // 先计算诺-达鲷的持续中毒候选，再按夜序判断投毒者是否能正常行动。
  for (const source of players) {
    if (
      !source.alive ||
      source.roleId !== "nodashii" ||
      ensureMarks(source.id).has("poisoned") ||
      ensureMarks(source.id).has("drunk")
    ) continue;
    const recordedTargets = players.filter((target) =>
      parsePlayerNotes(target.notes).some(
        (note) =>
          !note.resolved &&
          note.id === `${nodashiiPoisonNotePrefix}${source.id}`,
      ),
    );
    const targets = recordedTargets.length
      ? recordedTargets
      : getNearestPlayersByTeam(players, source.id, "镇民", getRole);
    nodashiiPoisonTargetsBySource.set(
      source.id,
      targets.map((target) => target.id),
    );
  }
  const isProvisionallyPoisonedByNodashii = (playerId: string) =>
    [...nodashiiPoisonTargetsBySource.values()].some((targetIds) =>
      targetIds.includes(playerId),
    );

  // 投毒者早于多数角色行动；先应用其本晚最终选择，供后续能力失效判断使用。
  for (const message of skillMessages) {
    if (
      message.round !== round ||
      message.role_id !== "poisoner" ||
      latestPoisonSeatsBySource.has(message.player_id)
    ) continue;
    const actingPlayer = playersById.get(message.player_id);
    if (
      !actingPlayer ||
      (!actingPlayer.alive &&
        !hasActiveVigormortisRetainedAbility(actingPlayer, players)) ||
      actingPlayer.roleId === "drunk" ||
      actingPlayer.roleId === "marionette" ||
      actingPlayer.roleId === "lunatic" ||
      ensureMarks(actingPlayer.id).has("poisoned") ||
      ensureMarks(actingPlayer.id).has("drunk") ||
      isProvisionallyPoisonedByNodashii(actingPlayer.id)
    ) continue;
    const body = getRoleSkillMessage(message.body) ?? message.body;
    const targetSeat = extractSeatNumbers(body)[0];
    if (targetSeat !== undefined) {
      latestPoisonSeatsBySource.set(message.player_id, [targetSeat]);
      markSeats([targetSeat], "poisoned");
    }
  }

  const activeNodashiiPoisonedPlayerIds = new Set<string>();
  nodashiiPoisonTargetsBySource.forEach((targetIds, sourceId) => {
    const source = playersById.get(sourceId);
    if (
      !source?.alive ||
      source.roleId !== "nodashii" ||
      ensureMarks(sourceId).has("poisoned") ||
      ensureMarks(sourceId).has("drunk")
    ) return;
    targetIds.forEach((targetId) => {
      ensureMarks(targetId).add("poisoned");
      activeNodashiiPoisonedPlayerIds.add(targetId);
    });
  });

  for (const message of skillMessages) {
    const actingPlayer = playersById.get(message.player_id);
    if (
      actingPlayer &&
      (actingPlayer.roleId === "drunk" ||
        actingPlayer.roleId === "marionette" ||
        actingPlayer.roleId === "lunatic")
    ) {
      continue;
    }
    const actingAbilitySuppressed = Boolean(
      actingPlayer &&
        (ensureMarks(actingPlayer.id).has("poisoned") ||
          ensureMarks(actingPlayer.id).has("drunk") ||
          getPhilosopherAbilityState(actingPlayer)?.hasAbilityEffect === false),
    );
    // 毒/保护默认只认本回合技能记录：首夜/当晚下毒后的白天仍生效，
    // 进入下一晚后旧毒自动失效，直到本晚重新下毒。
    if (message.round !== round) continue;
    const body = getRoleSkillMessage(message.body) ?? message.body;
    const attackedTarget = body.match(
      /本晚(?:攻击|复仇)目标[：:]\s*(\d+)\s*号/,
    );
    if (attackedTarget) markSeats([Number(attackedTarget[1])], "attacked");
    if (actingAbilitySuppressed) continue;

    if (
      !latestPoisonSeatsBySource.has(message.player_id) &&
      (message.role_id === "poisoner" ||
        message.role_id === "pukka" ||
        /本晚(?:新)?中毒目标|中毒目标/.test(body))
    ) {
      const seats = extractSeatNumbers(body);
      if (seats.length) {
        const previousPukkaSeat =
          message.role_id === "pukka"
            ? Number(body.match(/上一名中毒者\s*(\d+)\s*号/)?.[1])
            : undefined;
        latestPoisonSeatsBySource.set(
          message.player_id,
          previousPukkaSeat === seats[0] ? [] : [seats[0]],
        );
      }
    }
    if (
      message.role_id === "vigormortis"
    ) {
      const poisonClause = body
        .split("；")
        .find((clause) => clause.includes("中毒"));
      if (poisonClause) {
        markSeats(extractSeatNumbers(poisonClause), "poisoned");
      }
    }
    if (
      !latestProtectSeatsBySource.has(message.player_id) &&
      (message.role_id === "monk" ||
        message.role_id === "devils-advocate" ||
        /本晚(?:保护|免死)目标/.test(body))
    ) {
      const seats = extractSeatNumbers(body);
      if (seats.length) {
        latestProtectSeatsBySource.set(message.player_id, [seats[0]]);
      }
    }
  }

  latestPoisonSeatsBySource.forEach((seats) => markSeats(seats, "poisoned"));
  latestProtectSeatsBySource.forEach((seats) => markSeats(seats, "protected"));

  // 普卡的上一名中毒者会一直保持中毒，直到本晚普卡行动结算死亡并恢复健康。
  // 因此在本晚尚未记录普卡行动时，仍需把上一晚的目标标记出来。
  const hasCurrentPukkaAction = skillMessages.some(
    (message) => message.round === round && message.role_id === "pukka",
  );
  if (!hasCurrentPukkaAction) {
    const previousPukkaMessage = skillMessages
      .filter((message) => message.round < round && message.role_id === "pukka")
      .sort((left, right) => {
        if (left.round !== right.round) return right.round - left.round;
        return (
          new Date(right.created_at).getTime() -
          new Date(left.created_at).getTime()
        );
      })
      .find((message) => Boolean(getRoleSkillMessage(message.body)));
    const previousPukkaBody = previousPukkaMessage
      ? getRoleSkillMessage(previousPukkaMessage.body)
      : null;
    const previousPukkaSeat = previousPukkaBody
      ? extractSeatNumbers(previousPukkaBody)[0]
      : undefined;
    const previousPukka = previousPukkaMessage
      ? playersById.get(previousPukkaMessage.player_id)
      : null;
    if (
      previousPukkaSeat !== undefined &&
      previousPukka?.alive &&
      previousPukka.roleId === "pukka" &&
      !ensureMarks(previousPukka.id).has("poisoned") &&
      !ensureMarks(previousPukka.id).has("drunk")
    ) {
      markSeats([previousPukkaSeat], "poisoned");
    }
  }

  const markMeta: Record<
    NightStatusMark["kind"],
    { label: string; order: number }
  > = {
    attacked: { label: "被攻击", order: 0 },
    dead: { label: "死亡", order: 1 },
    poisoned: { label: "中毒", order: 2 },
    drunk: { label: "醉酒", order: 3 },
    protected: { label: "保护", order: 4 },
  };

  for (const player of players) {
    const marks = markSets.get(player.id);
    if (!marks?.size) {
      byPlayerId.set(player.id, []);
      continue;
    }
    byPlayerId.set(
      player.id,
      [...marks]
        .sort((left, right) => markMeta[left].order - markMeta[right].order)
        .map((kind) => ({
          key: kind,
          label:
            kind === "poisoned" &&
            activeNodashiiPoisonedPlayerIds.has(player.id)
              ? "诺-达鲷中毒"
              : markMeta[kind].label,
          kind,
        })),
    );
  }

  return byPlayerId;
};

const getSpyNightActionLines = (
  players: Player[],
  nightMessages: NightMessage[],
  round: number,
) => {
  const playersById = new Map(players.map((player) => [player.id, player]));

  return [...nightMessages]
    .filter((message) => message.round === round && message.role_id !== "spy")
    .map((message) => ({
      message,
      body: getRoleSkillMessage(message.body),
    }))
    .filter(
      (
        entry,
      ): entry is { message: NightMessage; body: string } =>
        entry.body !== null && !entry.body.startsWith("当前魔典："),
    )
    .sort(
      (left, right) =>
        new Date(left.message.created_at).getTime() -
        new Date(right.message.created_at).getTime(),
    )
    .map(({ message, body }) => {
      const player = playersById.get(message.player_id);
      const seat = player ? formatSeat(player.seat) : "未知座位";
      return `${seat} ${getRole(message.role_id).name}：${body}`;
    });
};

const chineseNumber = (value: number) => {
  const digits = ["零", "一", "二", "三", "四", "五", "六", "七", "八", "九"];
  if (value < 10) return digits[Math.max(0, value)];
  if (value < 20) return `十${value === 10 ? "" : digits[value - 10]}`;
  if (value < 100) {
    const tens = Math.floor(value / 10);
    const ones = value % 10;
    return `${digits[tens]}十${ones ? digits[ones] : ""}`;
  }
  return String(value);
};

const getGameStageLabel = (phase: Phase, round: number) => {
  if (phase === "夜晚" && round <= 1) return "首夜";
  const sequence = phase === "白天" ? round : Math.max(1, round - 1);
  return `第${chineseNumber(sequence)}${phase === "白天" ? "天" : "晚"}`;
};

const compactMessage = (body: string) =>
  body.replace(/\s+/g, " ").trim();

const getMessageSeatNumbers = (body: string) =>
  Array.from(new Set(body.match(/\d+号/g) ?? [])).map((seat) =>
    seat.replace("号", ""),
  );

const getSeatCardChoicePreview = (roleId: string, summary: string) => {
  const seats = getMessageSeatNumbers(summary);
  const target = seats[0] ? `${seats[0]}号` : "未记录";
  const selectedRole = summary.split("·").at(-1)?.trim() ?? "";
  if (roleId === "fortune-teller") {
    const targets = seats.length
      ? `${seats.slice(0, 2).join("+")}号`
      : "未记录";
    return `查${targets}·待回复`;
  }
  if (roleId === "imp" && summary.includes("自杀")) {
    return seats[1] ? `自杀→${seats[1]}号` : "自杀·待传承";
  }
  if (roleId === "philosopher") return selectedRole || "已选择能力";
  if (roleId === "gambler") {
    return `${target}·${selectedRole || "已猜角色"}`;
  }
  const prefixes: Record<string, string> = {
    monk: "保护",
    ravenkeeper: "查验",
    slayer: "射击",
    butler: "主人",
    poisoner: "中毒",
    imp: "攻击",
    gambler: "猜测",
    chambermaid: "查验",
    nightwatchman: "通知",
    moonchild: "选择",
    klutz: "选择",
    godfather: "攻击",
    pukka: "下毒",
    vigormortis: "攻击",
    nodashii: "攻击",
  };
  return `${prefixes[roleId] ?? "选择"}${target}`;
};

const getSeatCardSkillPreview = (roleId: string, body: string) => {
  const message = compactMessage(body);
  const seats = getMessageSeatNumbers(message);
  const target = seats[0] ? `${seats[0]}号` : "未记录";
  const shownRole = message.match(/(?:有一人是|是)([^，。]+)$/)?.[1] ?? "";
  const count = message.match(/\d+/)?.[0] ?? "?";

  if (["washerwoman", "librarian", "investigator"].includes(roleId)) {
    if (message.includes("没有外来者")) return "无外来者";
    const targets = seats.length
      ? `${seats.slice(0, 2).join("/")}号`
      : "座位未记录";
    return `${targets}·${shownRole || "已发送"}`;
  }

  switch (roleId) {
    case "chef":
      return `邪恶相邻${count}对`;
    case "empath":
      return `邻座邪恶${count}人`;
    case "fortune-teller": {
      const targets = seats.length
        ? `${seats.slice(0, 2).join("+")}号`
        : "未记录";
      return `查${targets}·${getFortuneTellerResult(message).label}`;
    }
    case "monk":
      return `保护${target}`;
    case "undertaker":
      return `${target}·${shownRole || "已查验"}`;
    case "ravenkeeper":
      return `查${target}·${shownRole || "已回复"}`;
    case "butler":
      return `主人${target}`;
    case "poisoner":
      return `中毒${target}`;
    case "spy":
      return "已查看魔典";
    case "scarlet-woman":
      return message.includes("已继承") ? "已继承小恶魔" : "未触发继承";
    case "imp":
      return `攻击${target}${message.includes("自杀") ? "·自杀" : ""}`;
    case "grandmother":
      return `孙辈${target}·${shownRole || "已设置"}`;
    case "gambler":
      return `${target}·${message.includes("错误") ? "猜错" : message.includes("正确") ? "猜对" : "已判定"}`;
    case "chambermaid":
      return `醒来${message.match(/有\s*(\d+)\s*人因/)?.[1] ?? "?"}人`;
    case "philosopher":
      return `获得${(message.match(/获得了([^，；]+?)的能力/)?.[1] ?? shownRole) || "已选能力"}`;
    case "juggler":
      return `猜对${count}个`;
    case "oracle":
      return `死者邪恶${count}人`;
    case "nightwatchman":
      return `通知${target}`;
    case "moonchild":
      return `${target}·${message.includes("死亡") ? "今晚死亡" : "不死亡"}`;
    case "klutz":
      return `${target}·${message.includes("落败") ? "阵营落败" : "游戏继续"}`;
    case "godfather":
      return message.includes("外来者") && !message.includes("目标")
        ? "已查看外来者"
        : `攻击${target}`;
    case "marionette":
      return "恶魔已获知";
    case "pukka":
      return `下毒${target}`;
    case "vigormortis":
    case "nodashii":
      return `攻击${target}`;
    default:
      return message;
  }
};

const getSkillStageLabel = (roleId: string, round: number) =>
  getTroubleBrewingSkill(roleId)?.playerChoice?.phase === "day"
    ? getGameStageLabel("白天", round)
    : getGameStageLabel("夜晚", round);

const getSeatCardSkillStageLabel = (roleId: string, round: number) =>
  getTroubleBrewingSkill(roleId)?.playerChoice?.phase === "day"
    ? `${round}天`
    : round <= 1
      ? "首"
      : `${round - 1}晚`;

const getFortuneTellerResult = (body: string) => {
  if (
    body.includes("没有恶魔") ||
    body.includes("无恶魔") ||
    body.includes("否，两人都未被视为恶魔")
  ) {
    return { kind: "negative", label: "无恶魔" } as const;
  }
  if (
    body.includes("有恶魔") ||
    body.includes("是，其中一人被视为恶魔")
  ) {
    return { kind: "positive", label: "有恶魔" } as const;
  }
  return { kind: "unknown", label: "已回复" } as const;
};

const getFortuneTellerSeatsFromResult = (body: string) =>
  Array.from(new Set(body.match(/\d+号/g) ?? [])).slice(0, 2);

const getNextGameStage = (
  phase: Phase,
  round: number,
): Pick<GameState, "phase" | "round"> => {
  if (phase === "夜晚") return { phase: "白天", round: Math.max(1, round) };
  return { phase: "夜晚", round: round + 1 };
};

const getPreviousGameStage = (
  phase: Phase,
  round: number,
): Pick<GameState, "phase" | "round"> | null => {
  if (phase === "白天") return { phase: "夜晚", round: Math.max(1, round) };
  if (round <= 1) return null;
  return { phase: "白天", round: round - 1 };
};

function GameStageToolbar({
  state,
  onUpdate,
  className = "",
}: {
  state: GameState;
  onUpdate: (patch: Partial<GameState>) => void;
  className?: string;
}) {
  const currentStageLabel = getGameStageLabel(state.phase, state.round);
  const previousStage = getPreviousGameStage(state.phase, state.round);
  const previousStageLabel = previousStage
    ? getGameStageLabel(previousStage.phase, previousStage.round)
    : null;
  const nextStage = getNextGameStage(state.phase, state.round);
  const nextStageLabel = getGameStageLabel(nextStage.phase, nextStage.round);
  const StageIcon = state.phase === "白天" ? Sun : MoonStar;

  return (
    <div className={`night-stage-toolbar ${className}`.trim()}>
      <div>
        <p className="eyebrow">{state.players.length} 个座位 · {state.players.filter((player) => player.alive).length} 人存活</p>
        <h2>{scripts.find((script) => script.id === state.scriptId)?.name ?? "魔典"}</h2>
      </div>
      <div className="stage-control" aria-label="回合阶段切换">
        <button
          className="stage-step-button"
          onClick={() => {
            if (previousStage) {
              onUpdate({ ...previousStage, nightIndex: 0 });
            }
          }}
          disabled={!previousStage || !state.players.length}
          title={
            previousStageLabel
              ? `返回${previousStageLabel}`
              : "已经是最早阶段"
          }
          aria-label={
            previousStageLabel
              ? `返回${previousStageLabel}`
              : "已经是最早阶段"
          }
        >
          <ChevronLeft size={17} />
        </button>
        <div className={`stage-current phase-${state.phase}`}>
          <StageIcon size={16} />
          <span>
            <small>当前阶段</small>
            <b>{currentStageLabel}</b>
          </span>
        </div>
        <button
          className="stage-step-button stage-next"
          disabled={!state.players.length}
          onClick={() => onUpdate({ ...nextStage, nightIndex: 0 })}
          title={`进入${nextStageLabel}`}
          aria-label={`进入${nextStageLabel}`}
        >
          <span>进入{nextStageLabel}</span><ChevronRight size={17} />
        </button>
      </div>
    </div>
  );
}

const sampleRoles = [
  "washerwoman",
  "empath",
  "fortune-teller",
  "monk",
  "ravenkeeper",
  "poisoner",
  "imp",
];

const getDisguiseRoleId = (
  players: Player[],
  playerId: string,
  rolePool: RoleDefinition[],
  preferredRoleId = "",
  allowedTeams: Team[] = ["镇民"],
) => {
  const occupiedRoleIds = new Set(
    players
      .filter((player) => player.id !== playerId)
      .flatMap((player) => [player.roleId, player.drunkRoleId])
      .filter(Boolean),
  );
  const preferredRole = rolePool.find((role) => role.id === preferredRoleId);
  if (
    preferredRole &&
    allowedTeams.includes(preferredRole.team) &&
    !occupiedRoleIds.has(preferredRole.id)
  ) {
    return preferredRole.id;
  }
  return (
    rolePool.find(
      (role) =>
        allowedTeams.includes(role.team) && !occupiedRoleIds.has(role.id),
    )?.id ?? ""
  );
};

const formatSeatRoleIdentity = (player: Pick<Player, "seat" | "roleId">) =>
  `${formatSeat(player.seat)}（${getRole(player.roleId).name}）`;

const newPlayer = (seat: number, name = ""): Player => ({
  id: makeId(),
  seat,
  name,
  roleId: "washerwoman",
  drunkRoleId: "",
  alive: true,
  identityMessage: "",
  notes: "",
});

function App() {
  const params = new URLSearchParams(window.location.search);
  const roomCode = params.get("room");
  if (params.get("admin") === "1") return <AdminRooms />;
  return roomCode ? (
    <PlayerRoom roomCode={roomCode} />
  ) : (
    <GrimoireApp />
  );
}

function GrimoireApp() {
  const shared = getSharedState();
  const [state, setState] = useState<GameState>(() => {
    const saved = loadState();
    return shared
      ? { ...saved, ...shared, updatedAt: new Date().toISOString() }
      : saved;
  });
  const [activeTab, setActiveTab] = useState<TabId>("grimoire");
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | null>(null);
  const [seatLayout, setSeatLayout] = useState<"grid" | "circle">("grid");
  const [dayWorkspaceView, setDayWorkspaceView] =
    useState<DayWorkspaceView>("private-chats");
  const [toast, setToast] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [room, setRoom] = useState<SharedRoom | null>(null);
  const [roomPlayers, setRoomPlayers] = useState<PublicRoomPlayer[]>([]);
  const [nightMessages, setNightMessages] = useState<NightMessage[]>([]);
  const [playerMessages, setPlayerMessages] = useState<PlayerMessage[]>([]);
  const [dayPrivateThreads, setDayPrivateThreads] = useState<DayPrivateThread[]>([]);
  const [dayPrivateMessages, setDayPrivateMessages] = useState<DayPrivateMessage[]>([]);
  const [nominations, setNominations] = useState<Nomination[]>([]);
  const [votes, setVotes] = useState<DayVote[]>([]);
  const [dayResolutions, setDayResolutions] = useState<DayResolution[]>([]);
  const [readPlayerMessageIds, setReadPlayerMessageIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [roomBusy, setRoomBusy] = useState(false);
  const [roomReady, setRoomReady] = useState(false);
  const [syncStatus, setSyncStatus] = useState<
    "idle" | "syncing" | "synced" | "error"
  >("idle");

  useEffect(() => {
    localStorage.setItem("xueran-grimoire-v1", JSON.stringify(state));
  }, [state]);

  useEffect(() => {
    setState((current) => {
      const rolePool = getScriptRoles(current.scriptId);
      let players = current.players;
      for (const player of current.players) {
        if (player.roleId !== "marionette") continue;
        const shownRole = rolePool.find(
          (role) => role.id === player.drunkRoleId,
        );
        if (shownRole?.team === "镇民") continue;
        const drunkRoleId = getDisguiseRoleId(
          players,
          player.id,
          rolePool,
          "",
          ["镇民"],
        );
        if (drunkRoleId === player.drunkRoleId) continue;
        players = players.map((candidate) =>
          candidate.id === player.id
            ? { ...candidate, drunkRoleId }
            : candidate,
        );
      }
      return players === current.players
        ? current
        : {
            ...current,
            players,
            updatedAt: new Date().toISOString(),
          };
    });
  }, [state.players, state.scriptId]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 2600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (!room) {
      setReadPlayerMessageIds(new Set());
      return;
    }
    try {
      const saved = JSON.parse(
        localStorage.getItem(`xueran-host-read-messages-${room.id}`) ?? "[]",
      );
      setReadPlayerMessageIds(
        new Set(
          Array.isArray(saved)
            ? saved.filter((messageId): messageId is string => typeof messageId === "string")
            : [],
        ),
      );
    } catch {
      setReadPlayerMessageIds(new Set());
    }
  }, [room]);

  const refreshRoomAdmin = useCallback(async (targetRoom: SharedRoom) => {
    const [
      latestRoom,
      players,
      messages,
      incomingMessages,
      nextDayPrivateThreads,
      nextDayPrivateMessages,
      nextNominations,
      nextVotes,
      nextDayResolutions,
    ] = await Promise.all([
      findRoomByCode(targetRoom.code),
      getRoomPlayers(targetRoom.id),
      getRoomNightMessages(targetRoom.id),
      getRoomPlayerMessages(targetRoom.id),
      getRoomDayPrivateThreads(targetRoom.id),
      getRoomDayPrivateMessages(targetRoom.id),
      getRoomNominations(targetRoom.id),
      getRoomVotes(targetRoom.id),
      getRoomDayResolutions(targetRoom.id),
    ]);
    if (!latestRoom || latestRoom.status === "closed") {
      localStorage.removeItem(activeRoomStorageKey);
      setRoom(null);
      setRoomReady(false);
      setRoomPlayers([]);
      setNightMessages([]);
      setPlayerMessages([]);
      setDayPrivateThreads([]);
      setDayPrivateMessages([]);
      setNominations([]);
      setVotes([]);
      setDayResolutions([]);
      setSyncStatus("idle");
      setToast("共享房间已由管理员关闭");
      return;
    }
    setRoomPlayers(players);
    setNightMessages(messages);
    setPlayerMessages(incomingMessages);
    setDayPrivateThreads(nextDayPrivateThreads);
    setDayPrivateMessages(nextDayPrivateMessages);
    setNominations(nextNominations);
    setVotes(nextVotes);
    setDayResolutions(nextDayResolutions);
  }, []);

  const unreadPlayerMessages = useMemo(
    () =>
      playerMessages.filter(
        (message) => !readPlayerMessageIds.has(message.id),
      ),
    [playerMessages, readPlayerMessageIds],
  );
  const markPlayerMessagesRead = useCallback(
    (playerId: string) => {
      if (!room) return;
      const messageIds = playerMessages
        .filter((message) => message.player_id === playerId)
        .map((message) => message.id);
      if (!messageIds.length) return;

      setReadPlayerMessageIds((current) => {
        if (messageIds.every((messageId) => current.has(messageId))) {
          return current;
        }
        const next = new Set(current);
        messageIds.forEach((messageId) => next.add(messageId));
        localStorage.setItem(
          `xueran-host-read-messages-${room.id}`,
          JSON.stringify([...next]),
        );
        return next;
      });
    },
    [playerMessages, room],
  );

  useEffect(() => {
    let cancelled = false;
    const restoreRoom = async () => {
      const code = localStorage.getItem(activeRoomStorageKey);
      if (!code) return;
      try {
        const session = await ensureAnonymousSession();
        const savedRoom = await findRoomByCode(code);
        if (!savedRoom || savedRoom.status !== "open") {
          localStorage.removeItem(activeRoomStorageKey);
          return;
        }
        const cloudState = await loadHostRoom(savedRoom, session.user);
        if (cancelled) return;
        setState(cloudState);
        setRoom(savedRoom);
        setRoomReady(true);
        setSyncStatus("synced");
        await refreshRoomAdmin(savedRoom);
      } catch {
        localStorage.removeItem(activeRoomStorageKey);
      }
    };
    void restoreRoom();
    return () => {
      cancelled = true;
    };
  }, [refreshRoomAdmin]);

  useEffect(() => {
    if (!room || !roomReady) return;
    setSyncStatus("syncing");
    const timer = window.setTimeout(() => {
      void syncRoom(room.id, state)
        .then(() => {
          setSyncStatus("synced");
          return refreshRoomAdmin(room);
        })
        .catch(() => setSyncStatus("error"));
    }, 650);
    return () => window.clearTimeout(timer);
  }, [refreshRoomAdmin, room, roomReady, state]);

  useEffect(() => {
    if (!room) return;
    const interval = window.setInterval(() => {
      void refreshRoomAdmin(room).catch(() => undefined);
    }, 3500);
    const channel = supabase
      .channel(`xueran-host-${room.id}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "xueran_claim_requests",
          filter: `room_id=eq.${room.id}`,
        },
        () => void refreshRoomAdmin(room),
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "xueran_players",
          filter: `room_id=eq.${room.id}`,
        },
        () => void refreshRoomAdmin(room),
      )
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "xueran_night_messages",
          filter: `room_id=eq.${room.id}`,
        },
        () => void refreshRoomAdmin(room),
      )
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "xueran_player_messages",
          filter: `room_id=eq.${room.id}`,
        },
        () => void refreshRoomAdmin(room),
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "xueran_day_private_threads",
          filter: `room_id=eq.${room.id}`,
        },
        () => void refreshRoomAdmin(room),
      )
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "xueran_day_private_messages",
          filter: `room_id=eq.${room.id}`,
        },
        () => void refreshRoomAdmin(room),
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "xueran_nominations",
          filter: `room_id=eq.${room.id}`,
        },
        () => void refreshRoomAdmin(room),
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "xueran_day_resolutions",
          filter: `room_id=eq.${room.id}`,
        },
        () => void refreshRoomAdmin(room),
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "xueran_votes" },
        () => void refreshRoomAdmin(room),
      )
      .subscribe();
    return () => {
      window.clearInterval(interval);
      void supabase.removeChannel(channel);
    };
  }, [refreshRoomAdmin, room]);

  const isFirstNight = state.phase === "夜晚" && state.round <= 1;
  const previousDayResolution = useMemo(
    () =>
      state.round > 1
        ? dayResolutions.find(
            (resolution) => resolution.round === state.round - 1,
          )
        : undefined,
    [dayResolutions, state.round],
  );
  const activeDeathTriggeredPlayerIds = useMemo(() => {
    const playerIds = new Set<string>();
    nightMessages.forEach((message) => {
      if (
        message.round === state.round &&
        message.body === ravenkeeperDeathNotice
      ) {
        playerIds.add(message.player_id);
      }
    });
    if (state.round > 1) {
      playerMessages.forEach((message) => {
        const choice = parsePlayerSkillChoiceMessage(message.body);
        const player = state.players.find(
          (candidate) => candidate.id === message.player_id,
        );
        if (
          message.round === state.round - 1 &&
          choice?.roleId === "moonchild" &&
          player &&
          !player.alive
        ) {
          playerIds.add(message.player_id);
        }
      });
    }
    state.players.forEach((player) => {
      if (
        !player.alive &&
        player.roleId === "barber" &&
        parsePlayerNotes(player.notes).some(
          (note) => note.id.startsWith(barberDeathNotePrefix) && !note.resolved,
        )
      ) {
        playerIds.add(player.id);
      }
    });
    return playerIds;
  }, [nightMessages, playerMessages, state.players, state.round]);
  const demonKilledPlayerIds = useMemo(() => {
    const playerIds = new Set<string>();
    const playersBySeat = new Map(
      state.players.map((player) => [player.seat, player]),
    );
    const playersById = new Map(
      state.players.map((player) => [player.id, player]),
    );
    nightMessages.forEach((message) => {
      if (message.round !== state.round) return;
      const actingPlayer = playersById.get(message.player_id);
      if (!actingPlayer || getRole(actingPlayer.roleId).team !== "恶魔") return;
      const body = getRoleSkillMessage(message.body) ?? message.body;
      const attackedSeat = body.match(/本晚攻击目标[：:]\s*(\d+)\s*号/)?.[1];
      const pukkaDeathSeat = body.match(
        /上一名中毒者\s*(\d+)\s*号结算死亡/,
      )?.[1];
      [attackedSeat, pukkaDeathSeat].forEach((seatText) => {
        if (!seatText) return;
        const target = playersBySeat.get(Number(seatText));
        if (target && !target.alive) playerIds.add(target.id);
      });
    });
    return playerIds;
  }, [nightMessages, state.players, state.round]);
  const nightActionContext = useMemo(
    () => ({
      executedPlayerId:
        previousDayResolution?.executed_player_died === false ||
        previousDayResolution?.executed_player_was_alive === false
          ? null
          : previousDayResolution?.executed_player_id ?? null,
      activeDeathTriggeredPlayerIds,
      demonKilledPlayerIds,
    }),
    [
      activeDeathTriggeredPlayerIds,
      demonKilledPlayerIds,
      previousDayResolution?.executed_player_id,
      previousDayResolution?.executed_player_died,
      previousDayResolution?.executed_player_was_alive,
    ],
  );
  const nightActions = useMemo(
    () =>
      getNightActions(
        state.players,
        isFirstNight,
        state.scriptId,
        state.round,
        nightActionContext,
      ),
    [isFirstNight, nightActionContext, state.players, state.round, state.scriptId],
  );
  const currentNightAction =
    nightActions[state.nightIndex] ?? nightActions[0];
  const aliveCount = state.players.filter((player) => player.alive).length;
  const selectedRole = currentNightAction?.role ?? null;
  const abilityDisabledPlayerIds = useMemo(() => {
    const statuses = getNightStatusMarksForPlayers(
      state.players,
      nightMessages,
      state.round,
    );
    return new Set(
      state.players
        .filter((player) =>
          getPhilosopherAbilityState(player)?.hasAbilityEffect === false ||
          (statuses.get(player.id) ?? []).some(
            (mark) => mark.kind === "poisoned" || mark.kind === "drunk",
          ),
        )
        .map((player) => player.id),
    );
  }, [nightMessages, state.players, state.round]);
  const teaLadyProtectionSources = useMemo(
    () =>
      getTeaLadyProtectionSources(
        state.players,
        abilityDisabledPlayerIds,
        (roleId) => getRole(roleId).team,
      ),
    [abilityDisabledPlayerIds, state.players],
  );
  const retainedAbilityPlayerIds = useMemo(
    () =>
      new Set(
        state.players
          .filter((player) =>
            hasActiveVigormortisRetainedAbility(player, state.players),
          )
          .map((player) => player.id),
      ),
    [state.players],
  );
  const devilsAdvocateProtectedPlayerIds = useMemo(
    () =>
      getDevilsAdvocateProtectedPlayerIds(
        state.players,
        nightMessages,
        state.round,
        abilityDisabledPlayerIds,
        retainedAbilityPlayerIds,
      ),
    [
      abilityDisabledPlayerIds,
      nightMessages,
      retainedAbilityPlayerIds,
      state.players,
      state.round,
    ],
  );

  const update = (patch: Partial<GameState>) => {
    setState((current) => ({
      ...current,
      ...patch,
      updatedAt: new Date().toISOString(),
    }));
  };

  useEffect(() => {
    const selectedAction = nightActions[state.nightIndex];
    if (!selectedAction || selectedAction.canAct) return;
    const nextActionIndex = nightActions.findIndex((action) => action.canAct);
    if (nextActionIndex < 0) return;
    setState((current) =>
      current.nightIndex === nextActionIndex
        ? current
        : {
            ...current,
            nightIndex: nextActionIndex,
            updatedAt: new Date().toISOString(),
          },
    );
  }, [nightActions, state.nightIndex]);

  const updatePlayer = (id: string, patch: Partial<Player>) => {
    setState((current) => {
      const previousPlayer = current.players.find((player) => player.id === id);
      const players =
        previousPlayer?.roleId === "philosopher" &&
        patch.roleId !== undefined &&
        patch.roleId !== "philosopher"
          ? clearPhilosopherAbility(current.players, id)
          : current.players;
      const patchedPlayers = players.map((player) =>
        player.id === id ? { ...player, ...patch } : player,
      );
      return {
        ...current,
        players:
          patch.roleId !== undefined || patch.alive !== undefined
            ? reconcilePhilosopherDrunkenness(
                patchedPlayers,
                (roleId) => getRole(roleId).name,
              )
            : patchedPlayers,
        updatedAt: new Date().toISOString(),
      };
    });
  };

  const addPlayer = () => {
    if (state.players.length >= 20) {
      setToast("魔典最多支持 20 个座位");
      return;
    }
    setState((current) => ({
      ...current,
      players: [...current.players, newPlayer(current.players.length + 1)],
      updatedAt: new Date().toISOString(),
    }));
  };

  const removePlayer = (id: string) => {
    setState((current) => ({
      ...current,
      players: clearPhilosopherAbility(current.players, id)
        .filter((player) => player.id !== id)
        .map((player, index) => ({ ...player, seat: index + 1 })),
      updatedAt: new Date().toISOString(),
    }));
  };

  const quickStart = () => {
    const players = sampleRoles.map((roleId, index) => ({
      ...newPlayer(index + 1),
      roleId,
    }));
    update({ players, scriptId: "trouble-brewing", phase: "夜晚", round: 1, nightIndex: 0 });
    setToast("已载入 7 人示例局");
  };

  const prepareGame = (count: number, scriptId: string) => {
    try {
      const distribution = distributeRoles(count, scriptId);
      const players = distribution.roleIds.map((roleId, index) => ({
        ...newPlayer(index + 1),
        roleId,
        drunkRoleId: roleId === "drunk" ? distribution.drunkRoleId
          : roleId === "marionette" ? distribution.marionetteRoleId
          : roleId === "lunatic" ? distribution.lunaticRoleId : "",
      }));
      update({ players, scriptId, phase: "夜晚", round: 1, nightIndex: 0 });
      setToast(`已准备 ${count} 个座位并分配角色${distribution.setupNotes.length ? ` · ${distribution.setupNotes.join("、")}` : ""}`);
    } catch (reason) {
      setToast(reason instanceof Error ? reason.message : "开局准备失败");
    }
  };

  const assignRoles = () => {
    const playerCount = state.players.length;
    if (playerCount < 5 || playerCount > 15) {
      setToast("标准角色分配需要 5 至 15 名玩家");
      return;
    }

    const currentRoleIds = state.players.map((player) => player.roleId);
    const rolesAlreadyAssigned = new Set(currentRoleIds).size === playerCount;
    if (
      rolesAlreadyAssigned &&
      !window.confirm("重新随机分配全部角色？现有角色、存活状态和角色备注将被替换。")
    ) {
      return;
    }

    try {
      const distribution = distributeRoles(playerCount, state.scriptId);
      setState((current) => ({
        ...current,
        phase: "夜晚",
        round: 1,
        nightIndex: 0,
        players: current.players.map((player, index) => ({
          ...player,
          roleId: distribution.roleIds[index],
          drunkRoleId:
            distribution.roleIds[index] === "drunk"
              ? distribution.drunkRoleId
              : distribution.roleIds[index] === "marionette"
                ? distribution.marionetteRoleId
                : distribution.roleIds[index] === "lunatic"
                  ? distribution.lunaticRoleId
              : "",
          alive: true,
          identityMessage: "",
          notes: "",
        })),
        updatedAt: new Date().toISOString(),
      }));
      const { counts } = distribution;
      const setupCopy = distribution.setupNotes.length
        ? `（${distribution.setupNotes.join("、")}）`
        : "";
      setToast(
        `已分配：${counts.镇民}镇民 · ${counts.外来者}外来者 · ${counts.爪牙}爪牙 · ${counts.恶魔}恶魔${setupCopy}`,
      );
    } catch (reason) {
      setToast(reason instanceof Error ? reason.message : "角色分配失败");
    }
  };

  const resetGame = async () => {
    if (
      !window.confirm(
        room
          ? "重新开始一局？将保留房间、座位、已入座玩家和当前角色，清空全部聊天记录、备注与存活状态。"
          : "重新开始一局？将保留当前座位和角色，清空备注并恢复全员存活。",
      )
    ) {
      return;
    }

    const nextState: GameState = {
      ...state,
      phase: "夜晚",
      round: 1,
      nightIndex: 0,
      storytellerNotes: "",
      players: state.players.map((player) => ({
        ...player,
        alive: true,
        identityMessage: "",
        notes: "",
      })),
      updatedAt: new Date().toISOString(),
    };

    if (!room) {
      setState(nextState);
      setNightMessages([]);
      setPlayerMessages([]);
      setActiveTab("grimoire");
      setToast("已重开一局，当前玩家和角色已保留");
      return;
    }

    setRoomBusy(true);
    setRoomReady(false);
    setSyncStatus("syncing");
    try {
      await resetRoom(room.id);
      await syncRoom(room.id, nextState);
      setState(nextState);
      setNightMessages([]);
      setPlayerMessages([]);
      localStorage.removeItem(`xueran-demon-bluffs-${room.id}`);
      setRoom((current) =>
        current
          ? {
              ...current,
              phase: "夜晚",
              round: 1,
              updated_at: new Date().toISOString(),
            }
          : current,
      );
      await refreshRoomAdmin(room);
      setActiveTab("grimoire");
      setSyncStatus("synced");
      setToast("已重开一局，已入座玩家全部保留");
    } catch {
      setSyncStatus("error");
      setToast("重开失败，请检查 Supabase 数据库配置");
    } finally {
      setRoomReady(true);
      setRoomBusy(false);
    }
  };

  const shareGame = async () => {
    if (!window.confirm("魔典链接包含所有玩家的真实角色，仅适合分享给其他说书人。确认复制？给玩家发送身份请使用共享房间。")) return;
    const url = buildShareUrl(state);
    try {
      await navigator.clipboard.writeText(url);
      setToast("分享链接已复制");
    } catch {
      window.prompt("复制这个分享链接", url);
    }
  };

  const startSharedRoom = async () => {
    setRoomBusy(true);
    try {
      await ensureAnonymousSession();
      const nextRoom = await createRoom(state);
      localStorage.setItem(activeRoomStorageKey, nextRoom.code);
      setRoom(nextRoom);
      setRoomReady(true);
      setSyncStatus("synced");
      await refreshRoomAdmin(nextRoom);
      setToast("共享房间已创建，所有玩家可扫描同一个二维码");
    } catch (reason) {
      setToast(
        reason instanceof Error && /anonymous/i.test(reason.message)
          ? "请先在 Supabase 中启用匿名登录"
          : "房间创建失败，请检查 Supabase 配置",
      );
    } finally {
      setRoomBusy(false);
    }
  };

  const shareRoom = async () => {
    if (!room) return;
    const url = buildRoomUrl(room.code);
    try {
      if (navigator.share) {
        await navigator.share({
          title: `儿戏的血染钟楼房间 ${room.code}`,
          text: "打开链接，填写你的名字并选择现场座位号。",
          url,
        });
        return;
      }
      await navigator.clipboard.writeText(url);
      setToast("统一房间链接已复制");
    } catch (reason) {
      if (reason instanceof DOMException && reason.name === "AbortError") return;
      try {
        await navigator.clipboard.writeText(url);
        setToast("统一房间链接已复制");
      } catch {
        window.prompt("复制统一房间链接", url);
      }
    }
  };

  const handleRevokeClaim = async (playerId: string) => {
    if (!room) return;
    try {
      await revokeClaim(playerId);
      await refreshRoomAdmin(room);
      setToast("已撤销该设备的身份访问");
    } catch {
      setToast("撤销失败，请稍后重试");
    }
  };

  const handleToggleSimulation = async (enabled: boolean) => {
    if (!room) return;
    setRoomBusy(true);
    try {
      await setRoomSimulation(room.id, enabled);
      setRoom((current) =>
        current ? { ...current, simulation_enabled: enabled } : current,
      );
      await refreshRoomAdmin(room);
      setToast(
        enabled
          ? "模拟模式已开启，所有空座均视为已入座"
          : "模拟模式已关闭，真实玩家保持入座",
      );
    } catch {
      setToast("模拟开关启用失败，请检查 Supabase 数据库配置");
    } finally {
      setRoomBusy(false);
    }
  };

  const endSharedRoom = async () => {
    if (!room || !window.confirm("结束共享房间？所有玩家将无法继续查看身份。")) return;
    try {
      await closeRoom(room.id);
      localStorage.removeItem(activeRoomStorageKey);
      setRoom(null);
      setRoomReady(false);
      setRoomPlayers([]);
      setNightMessages([]);
      setPlayerMessages([]);
      setNominations([]);
      setVotes([]);
      setDayResolutions([]);
      setSyncStatus("idle");
      setToast("共享房间已结束，本地魔典仍然保留");
    } catch {
      setToast("结束房间失败，请稍后重试");
    }
  };

  const changeNight = (offset: number) => {
    if (!nightActions.length) return;
    for (let step = 1; step <= nightActions.length; step += 1) {
      const nextIndex =
        (state.nightIndex + offset * step + nightActions.length) %
        nightActions.length;
      if (nightActions[nextIndex]?.canAct) {
        update({ nightIndex: nextIndex });
        return;
      }
    }
  };

  const handleSendNightMessage = async ({
    playerId,
    roleId,
    body,
  }: {
    playerId: string;
    roleId: string;
    body: string;
  }) => {
    if (!room) throw new Error("请先创建共享房间");
    const recipient = state.players.find((player) => player.id === playerId);
    const philosopherAbilityRoleId = recipient
      ? getPhilosopherAbilityRoleId(recipient)
      : "";
    const playerVisibleRoleId =
      recipient && philosopherAbilityRoleId === roleId
        ? philosopherAbilityRoleId
        : recipient
          ? getPlayerVisibleRoleId(recipient.roleId, recipient.drunkRoleId)
          : roleId;
    const message = await sendNightMessage({
      roomId: room.id,
      playerId,
      roleId: playerVisibleRoleId,
      round: state.round,
      body,
    });
    setNightMessages((current) => [
      message,
      ...current.filter((item) => item.id !== message.id),
    ]);
    const target = roomPlayers.find((player) => player.id === playerId);
    setToast(`夜间信息已发送给${formatSeat(target?.seat)}`);
  };

  const handleSetPlayerAlive = async (playerId: string, alive: boolean) => {
    const player = state.players.find((item) => item.id === playerId);
    if (!player) return false;
    if (!alive && teaLadyProtectionSources.has(playerId)) {
      const sources = teaLadyProtectionSources.get(playerId) ?? [];
      setToast(
        `${formatSeat(player.seat)}受到${sources.map((sourceId) => formatSeat(state.players.find((item) => item.id === sourceId)?.seat)).join("、")}茶艺师保护，不能死亡`,
      );
      return false;
    }

    const players = reconcilePhilosopherDrunkenness(
      state.players.map((item) =>
        item.id === playerId
          ? {
              ...item,
              alive,
              notes:
                !alive && item.roleId === "barber"
                  ? serializePlayerNotes([
                      {
                        id: `${barberDeathNotePrefix}${state.round}`,
                        body: "理发师已死亡，等待恶魔决定是否交换角色",
                        createdAt: new Date().toISOString(),
                        stage: getGameStageLabel(state.phase, state.round),
                      },
                      ...parsePlayerNotes(item.notes).filter(
                        (note) => note.id !== `${barberDeathNotePrefix}${state.round}`,
                      ),
                    ])
                  : alive && item.roleId === "barber"
                    ? serializePlayerNotes(
                        parsePlayerNotes(item.notes).map((note) =>
                          note.id.startsWith(barberDeathNotePrefix) &&
                          !note.resolved
                            ? { ...note, resolved: true }
                            : note,
                        ),
                      )
                    : item.notes,
            }
          : item,
      ),
      (roleId) => getRole(roleId).name,
    );
    const nextState: GameState = {
      ...state,
      players,
      updatedAt: new Date().toISOString(),
    };
    setState(nextState);

    if (!room) return true;
    try {
      await syncRoom(room.id, nextState);
      setSyncStatus("synced");
    } catch {
      setSyncStatus("error");
      setToast(`未能同步${formatSeat(player.seat)}的生死状态，请重试`);
      return false;
    }

    if (alive) return true;

    const visibleRoleId =
      getPhilosopherAbilityRoleId(player) ||
      getPlayerVisibleRoleId(player.roleId, player.drunkRoleId);
    const notice = getDeathTriggeredAbilityNotice(visibleRoleId);
    const roomPlayer = roomPlayers.find((item) => item.id === playerId);
    if (
      !notice ||
      !roomPlayer?.is_claimed ||
      (visibleRoleId === "ravenkeeper" && state.phase !== "夜晚")
    ) {
      return true;
    }

    try {
      await handleSendNightMessage({
        playerId,
        roleId: visibleRoleId,
        body: notice,
      });
      return true;
    } catch {
      setToast(`已将${formatSeat(player.seat)}标记为死亡，但触发通知发送失败`);
      return false;
    }
  };

  const handleCloseNomination = async (nominationId: string) => {
    if (!room || roomBusy) return;
    if (!window.confirm("确认结束当前提名的计票？结束后玩家不能继续投票。")) {
      return;
    }
    setRoomBusy(true);
    try {
      await closeNomination(nominationId);
      await refreshRoomAdmin(room);
      setToast("本轮计票已结束");
    } catch {
      setToast("结束计票失败，请刷新后重试");
    } finally {
      setRoomBusy(false);
    }
  };

  const handleFinalizeExecution = async () => {
    if (!room || roomBusy || state.phase !== "白天") return;
    if (!window.confirm("确认结束今天的提名，并按照当前最高票结果结算处决？")) {
      return;
    }
    setRoomBusy(true);
    try {
      const leader = getRulesExecutionLeader(
        nominations.filter((nomination) => nomination.round === state.round),
      );
      const predictedPlayer = leader
        ? state.players.find((player) => player.id === leader.nomineePlayerId)
        : null;
      const protectionReasons = predictedPlayer
        ? [
            ...(teaLadyProtectionSources.has(predictedPlayer.id)
              ? ["茶艺师保护"]
              : []),
            ...(devilsAdvocateProtectedPlayerIds.has(predictedPlayer.id)
              ? ["魔鬼代言人保护"]
              : []),
          ]
        : [];
      const result = await finalizeExecution(
        room.id,
        state.round,
        protectionReasons.length > 0,
      );
      const executedPlayer = result.executed_player_id
        ? state.players.find((player) => player.id === result.executed_player_id)
        : null;
      if (executedPlayer?.alive && result.executed_player_died) {
        const activeMinstrels = state.players.filter(
          (player) =>
            player.alive &&
            player.roleId === "minstrel" &&
            !abilityDisabledPlayerIds.has(player.id),
        );
        const minstrelTriggered =
          getRole(executedPlayer.roleId).team === "爪牙" &&
          activeMinstrels.length > 0;
        const drunkStage = getGameStageLabel("夜晚", state.round + 1);
        const nextPlayers = reconcilePhilosopherDrunkenness(
          state.players.map((player) => {
            const notes = parsePlayerNotes(player.notes);
            const deathNotes =
              player.id === executedPlayer.id && player.roleId === "barber"
                ? [
                    {
                      id: `${barberDeathNotePrefix}${state.round}`,
                      body: "理发师已死亡，等待恶魔决定是否交换角色",
                      createdAt: new Date().toISOString(),
                      stage: getGameStageLabel(state.phase, state.round),
                    } satisfies PlayerNoteEntry,
                  ]
                : [];
            const minstrelNotes = minstrelTriggered && player.roleId !== "minstrel"
              ? activeMinstrels.map(
                  (minstrel) =>
                    ({
                      id: `${minstrelDrunkNotePrefix}${minstrel.id}:${state.round}`,
                      body: "吟游诗人能力：醉酒至明天黄昏",
                      createdAt: new Date().toISOString(),
                      stage: drunkStage,
                    }) satisfies PlayerNoteEntry,
                )
              : [];
            const replacedNoteIds = new Set(
              [...deathNotes, ...minstrelNotes].map((note) => note.id),
            );
            return {
              ...player,
              alive: player.id === executedPlayer.id ? false : player.alive,
              notes: serializePlayerNotes([
                ...deathNotes,
                ...minstrelNotes,
                ...notes.filter((note) => !replacedNoteIds.has(note.id)),
              ]),
            };
          }),
          (roleId) => getRole(roleId).name,
        );
        const nextState = {
          ...state,
          players: nextPlayers,
          updatedAt: new Date().toISOString(),
        };
        setState(nextState);
        await syncRoom(room.id, nextState);
        const visibleRoleId =
          getPhilosopherAbilityRoleId(executedPlayer) ||
          getPlayerVisibleRoleId(executedPlayer.roleId, executedPlayer.drunkRoleId);
        const notice = getDeathTriggeredAbilityNotice(visibleRoleId);
        const roomPlayer = roomPlayers.find((item) => item.id === executedPlayer.id);
        if (notice && roomPlayer?.is_claimed) {
          await handleSendNightMessage({
            playerId: executedPlayer.id,
            roleId: visibleRoleId,
            body: notice,
          });
        }
      }
      await refreshRoomAdmin(room);
      setToast(
        executedPlayer
          ? result.executed_player_died
            ? `${formatSeat(executedPlayer.seat)}已被处决并死亡`
            : `${formatSeat(executedPlayer.seat)}已被处决但因${protectionReasons.join("与") || "能力"}没有死亡`
          : "今日投票结束，无人被处决",
      );
    } catch {
      setToast("处决结算失败，请先结束当前计票");
    } finally {
      setRoomBusy(false);
    }
  };

  const handleSimulatePlayerMessage = async (
    playerId: string,
    body: string,
  ) => {
    if (!room) throw new Error("请先创建共享房间");
    try {
      const message = await simulatePlayerMessage({
        roomId: room.id,
        playerId,
        body,
      });
      setPlayerMessages((current) => [
        message,
        ...current.filter((item) => item.id !== message.id),
      ]);
      const target = roomPlayers.find((player) => player.id === playerId);
      setToast(`已模拟 ${formatSeat(target?.seat)} 玩家消息`);
    } catch (reason) {
      setToast(
        reason instanceof Error &&
          /function|schema cache|simulate_player_message/i.test(reason.message)
          ? "玩家模拟数据库尚未配置"
          : "模拟玩家消息发送失败",
      );
      throw reason;
    }
  };

  const handleSimulateDayPrivateMessage = async (
    senderPlayerId: string,
    recipientPlayerId: string,
    body: string,
  ) => {
    if (!room) throw new Error("请先创建共享房间");
    try {
      await simulateDayPrivateMessage({
        roomId: room.id,
        senderPlayerId,
        recipientPlayerId,
        body,
      });
      await refreshRoomAdmin(room);
      setToast("已模拟玩家发送白天私聊");
    } catch (reason) {
      setToast("模拟白天私聊发送失败");
      throw reason;
    }
  };

  const handleSimulateNomination = async (
    nominatorPlayerId: string,
    nomineePlayerId: string,
  ) => {
    if (!room) throw new Error("请先创建共享房间");
    try {
      await simulateNomination({
        roomId: room.id,
        nominatorPlayerId,
        nomineePlayerId,
      });
      await refreshRoomAdmin(room);
      setToast("已模拟玩家发起提名");
    } catch (reason) {
      setToast("模拟提名失败");
      throw reason;
    }
  };

  const handleSimulateVote = async (
    nominationId: string,
    voterPlayerId: string,
  ) => {
    if (!room) throw new Error("请先创建共享房间");
    try {
      await simulateVote({ nominationId, voterPlayerId });
      await refreshRoomAdmin(room);
      setToast("已模拟玩家投票");
    } catch (reason) {
      setToast("模拟投票失败");
      throw reason;
    }
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand-lockup">
          <div className="brand-seal" aria-hidden="true">
            <RoleIcon roleId="imp" size={24} className="brand-game-icon" />
          </div>
          <h1>儿戏的血染钟楼</h1>
        </div>
        <div className="top-actions">
          <span className={room ? "local-badge cloud-badge" : "local-badge"}>
            <span className="status-dot" />
            {room ? `房间 ${room.code}` : "本地模式"}
          </span>
          <button className="icon-button with-label" onClick={shareGame} aria-label="分享魔典" title="分享完整魔典给说书人">
            <Share2 size={16} />
            <span className="share-label">分享魔典</span>
          </button>
          <button
            className="icon-button danger-button"
            onClick={() => void resetGame()}
            title="保留玩家并重开" aria-label="重开一局"
            disabled={roomBusy}
          >
            <RotateCcw size={16} />
            <span className="desktop-only">重开一局</span>
          </button>
        </div>
      </header>

      <main className="workspace">
        <GameStageToolbar className="game-overview" state={state} onUpdate={(patch) => {
          update(patch);
          if (patch.phase) setActiveTab(patch.phase === "白天" ? "day" : "night");
        }} />
        <nav className="tab-bar" aria-label="魔典导航">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                className={activeTab === tab.id ? "tab active" : "tab"}
                key={tab.id}
                aria-current={activeTab === tab.id ? "page" : undefined}
                onClick={() => setActiveTab(tab.id)}
              >
                <Icon size={17} />
                {tab.label}
                {tab.id === "night" && nightActions.length > 0 ? (
                  <span className="tab-count">{nightActions.length}</span>
                ) : tab.id === "messages" &&
                  unreadPlayerMessages.length > 0 ? (
                  <span className="tab-count">
                    {unreadPlayerMessages.length}
                  </span>
                ) : null}
              </button>
            );
          })}
        </nav>

        {activeTab === "grimoire" ? (
          <GrimoirePanel
            state={state}
            aliveCount={aliveCount}
            selectedPlayerId={selectedPlayerId}
            onSelectPlayer={setSelectedPlayerId}
            seatLayout={seatLayout}
            onSelectLayout={setSeatLayout}
            onUpdatePlayer={updatePlayer}
            onSetPlayerAlive={(playerId, alive) =>
              void handleSetPlayerAlive(playerId, alive)
            }
            onRemovePlayer={removePlayer}
            onAddPlayer={addPlayer}
            onAssignRoles={assignRoles}
            onQuickStart={quickStart}
            onPrepareGame={prepareGame}
            roomPlayers={roomPlayers}
            nightMessages={nightMessages}
            playerMessages={playerMessages}
            roomPanel={
              <HostRoomPanel
                room={room}
                roomUrl={room ? buildRoomUrl(room.code) : ""}
                players={roomPlayers}
                busy={roomBusy}
                syncStatus={syncStatus}
                onCreate={() => void startSharedRoom()}
                onCopy={() => void shareRoom()}
                onRevoke={(playerId) => void handleRevokeClaim(playerId)}
                onClose={() => void endSharedRoom()}
              />
            }
          />
        ) : null}

        {activeTab === "night" ? (
          <NightPanel
            state={state}
            nightActions={nightActions}
            currentAction={currentNightAction}
            currentRole={selectedRole}
            room={room}
            roomPlayers={roomPlayers}
            nightMessages={nightMessages}
            playerMessages={playerMessages}
            nominations={nominations}
            unreadPlayerMessages={unreadPlayerMessages}
            nightActionContext={nightActionContext}
            onUpdate={update}
            onChangeNight={changeNight}
            onSetPlayerAlive={handleSetPlayerAlive}
            onSelectNight={(index) => update({ nightIndex: index })}
            onReadPlayerMessages={markPlayerMessagesRead}
            onSendMessage={handleSendNightMessage}
          />
        ) : null}

        {activeTab === "messages" ? (
          <HostMessagesPanel
            state={state}
            room={room}
            roomPlayers={roomPlayers}
            nightMessages={nightMessages}
            playerMessages={playerMessages}
            unreadPlayerMessages={unreadPlayerMessages}
            onReadPlayerMessages={markPlayerMessagesRead}
            onSendMessage={handleSendNightMessage}
          />
        ) : null}

        {activeTab === "day" ? (
          <div className="day-workspace">
            <div className="day-workspace-toolbar">
              <div className="day-workspace-title">
                <Sun size={18} />
                <div>
                  <strong>白天议事</strong>
                  <span>
                    第 {state.phase === "夜晚" ? Math.max(1, state.round - 1) : state.round} 天
                  </span>
                </div>
              </div>
              <div
                className="day-workspace-tabs"
                role="tablist"
                aria-label="白天顺序功能"
              >
                <button
                  className={dayWorkspaceView === "private-chats" ? "active" : ""}
                  role="tab"
                  aria-selected={dayWorkspaceView === "private-chats"}
                  onClick={() => setDayWorkspaceView("private-chats")}
                >
                  <MessageCircleMore size={15} />
                  白天私聊
                </button>
                <button
                  className={dayWorkspaceView === "voting" ? "active" : ""}
                  role="tab"
                  aria-selected={dayWorkspaceView === "voting"}
                  onClick={() => setDayWorkspaceView("voting")}
                >
                  <Gavel size={15} />
                  提名投票
                </button>
                <button
                  className={dayWorkspaceView === "abilities" ? "active" : ""}
                  role="tab"
                  aria-selected={dayWorkspaceView === "abilities"}
                  onClick={() => setDayWorkspaceView("abilities")}
                >
                  <Target size={15} />
                  白天技能
                </button>
              </div>
            </div>

            {dayWorkspaceView === "private-chats" ? (
              <HostPrivateChats
                roomAvailable={Boolean(room)}
                players={roomPlayers}
                threads={dayPrivateThreads}
                messages={dayPrivateMessages}
              />
            ) : dayWorkspaceView === "voting" ? (
              <HostVotingPanel
                roomAvailable={Boolean(room)}
                phase={state.phase}
                round={state.round}
                players={roomPlayers}
                gamePlayers={state.players}
                nominations={nominations}
                votes={votes}
                resolutions={dayResolutions}
                busy={roomBusy}
                abilityDisabledPlayerIds={abilityDisabledPlayerIds}
                onCloseNomination={handleCloseNomination}
                onFinalizeExecution={handleFinalizeExecution}
              />
            ) : (
              <HostDayAbilitiesPanel
                state={state}
                room={room}
                roomPlayers={roomPlayers}
                playerMessages={playerMessages}
                nightMessages={nightMessages}
                abilityDisabledPlayerIds={abilityDisabledPlayerIds}
                onSendMessage={handleSendNightMessage}
                onSetPlayerAlive={handleSetPlayerAlive}
              />
            )}
          </div>
        ) : null}

        {activeTab === "script" ? (
          <ScriptPanel
            scriptId={state.scriptId}
            roleFilter={roleFilter}
            onSelectScript={(scriptId) => update({ scriptId })}
            onFilter={setRoleFilter}
          />
        ) : null}

        {activeTab === "simulation" ? (
          <Suspense
            fallback={
              <div className="player-simulation-empty-page">
                <strong>正在加载玩家模拟模块</strong>
              </div>
            }
          >
            <PlayerSimulationConsole
              room={room}
              players={roomPlayers}
              gamePlayers={state.players}
              scriptId={state.scriptId}
              phase={state.phase}
              round={state.round}
              nightMessages={nightMessages}
              playerMessages={playerMessages}
              dayPrivateThreads={dayPrivateThreads}
              dayPrivateMessages={dayPrivateMessages}
              nominations={nominations}
              votes={votes}
              resolutions={dayResolutions}
              busy={roomBusy || syncStatus === "syncing"}
              onCreateRoom={startSharedRoom}
              onToggleSimulation={handleToggleSimulation}
              onSendPlayerMessage={handleSimulatePlayerMessage}
              onSendPrivateMessage={handleSimulateDayPrivateMessage}
              onNominate={handleSimulateNomination}
              onVote={handleSimulateVote}
            />
          </Suspense>
        ) : null}
      </main>

      <nav className="mobile-nav" aria-label="移动端导航">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              className={activeTab === tab.id ? "mobile-nav-item active" : "mobile-nav-item"}
              key={tab.id}
              aria-current={activeTab === tab.id ? "page" : undefined}
                onClick={() => setActiveTab(tab.id)}
            >
              <Icon size={19} />
              <span>{tab.label}</span>
              {tab.id === "messages" &&
              unreadPlayerMessages.length > 0 ? (
                <strong className="mobile-nav-badge">
                  {Math.min(
                    unreadPlayerMessages.length,
                    99,
                  )}
                </strong>
              ) : null}
            </button>
          );
        })}
      </nav>
      {toast ? <div className="toast" role="status">{toast}</div> : null}
    </div>
  );
}

function GrimoirePanel({
  state,
  aliveCount,
  selectedPlayerId,
  onSelectPlayer,
  seatLayout,
  onSelectLayout,
  onUpdatePlayer,
  onSetPlayerAlive,
  onRemovePlayer,
  onAddPlayer,
  onAssignRoles,
  onQuickStart,
  onPrepareGame,
  roomPlayers,
  nightMessages,
  playerMessages,
  roomPanel,
}: {
  state: GameState;
  aliveCount: number;
  selectedPlayerId: string | null;
  onSelectPlayer: (id: string | null) => void;
  seatLayout: "grid" | "circle";
  onSelectLayout: (layout: "grid" | "circle") => void;
  onUpdatePlayer: (id: string, patch: Partial<Player>) => void;
  onSetPlayerAlive: (id: string, alive: boolean) => void;
  onRemovePlayer: (id: string) => void;
  onAddPlayer: () => void;
  onAssignRoles: () => void;
  onQuickStart: () => void;
  onPrepareGame: (count: number, scriptId: string) => void;
  roomPlayers: PublicRoomPlayer[];
  nightMessages: NightMessage[];
  playerMessages: PlayerMessage[];
  roomPanel: ReactNode;
}) {
  const scriptRoles = getScriptRoles(state.scriptId);
  const [editorOpen, setEditorOpen] = useState(false);
  const roomPlayersBySeat = useMemo(
    () => new Map(roomPlayers.map((player) => [player.seat, player])),
    [roomPlayers],
  );
  const skillHistoryByPlayer = useMemo(() => {
    const byStage = new Map<string, { message: NightMessage; body: string }>();
    for (const message of nightMessages) {
      const skillBody = getRoleSkillMessage(message.body);
      if (!skillBody) continue;
      const key = `${message.player_id}:${message.role_id}:${message.round}`;
      const current = byStage.get(key);
      if (
        !current ||
        new Date(message.created_at).getTime() >
          new Date(current.message.created_at).getTime()
      ) {
        byStage.set(key, { message, body: skillBody });
      }
    }
    const history = new Map<
      string,
      { message: NightMessage; body: string }[]
    >();
    for (const entry of byStage.values()) {
      const key = `${entry.message.player_id}:${entry.message.role_id}`;
      const current = history.get(key) ?? [];
      current.push(entry);
      history.set(key, current);
    }
    history.forEach((entries) =>
      entries.sort(
        (left, right) =>
          new Date(right.message.created_at).getTime() -
          new Date(left.message.created_at).getTime(),
      ),
    );
    return history;
  }, [nightMessages]);
  const skillChoiceHistoryByPlayer = useMemo(() => {
    const byStage = new Map<
      string,
      {
        message: PlayerMessage;
        choice: NonNullable<
          ReturnType<typeof parsePlayerSkillChoiceMessage>
        >;
      }
    >();
    for (const message of playerMessages) {
      const choice = parsePlayerSkillChoiceMessage(message.body);
      if (!choice) continue;
      const key = `${message.player_id}:${choice.roleId}:${message.round}`;
      const current = byStage.get(key);
      if (
        !current ||
        new Date(message.created_at).getTime() >
          new Date(current.message.created_at).getTime()
      ) {
        byStage.set(key, { message, choice });
      }
    }
    const history = new Map<
      string,
      {
        message: PlayerMessage;
        choice: NonNullable<
          ReturnType<typeof parsePlayerSkillChoiceMessage>
        >;
      }[]
    >();
    for (const entry of byStage.values()) {
      const key = `${entry.message.player_id}:${entry.choice.roleId}`;
      const current = history.get(key) ?? [];
      current.push(entry);
      history.set(key, current);
    }
    history.forEach((entries) =>
      entries.sort(
        (left, right) =>
          new Date(right.message.created_at).getTime() -
          new Date(left.message.created_at).getTime(),
      ),
    );
    return history;
  }, [playerMessages]);
  const statusMarksByPlayerId = useMemo(
    () =>
      getNightStatusMarksForPlayers(
        state.players,
        nightMessages,
        state.round,
      ),
    [nightMessages, state.players, state.round],
  );
  const selectedPlayer =
    state.players.find((player) => player.id === selectedPlayerId) ??
    state.players[0];

  const getDisplayName = (player: Player) => {
    const roomPlayer = roomPlayersBySeat.get(player.seat);
    return (
      roomPlayer?.name.trim() ||
      player.name.trim() ||
      "等待玩家入座"
    );
  };
  const getTableName = (player: Player) => {
    const roomPlayer = roomPlayersBySeat.get(player.seat);
    return roomPlayer?.name.trim() || player.name.trim() || "待入座";
  };
  const currentStageLabel = getGameStageLabel(state.phase, state.round);

  return (
    <div className="dashboard-grid">
      <aside className="side-panel">
        {roomPanel}
      </aside>

      <section className="main-panel">
        <div className="panel-heading players-heading">
          <div className="players-title"><h2>我的魔典</h2><span>{state.players.length ? `${aliveCount} 人存活 / ${state.players.length} 人` : "从这里准备今晚的对局"}</span></div>
          <div className="heading-actions">
            {state.players.length > 0 ? (
              <button
                className="secondary-button assign-roles-button"
                onClick={onAssignRoles}
                title="自动配角支持 5–15 人"
                disabled={state.players.length < 5 || state.players.length > 15}
              >
                <Dices size={16} />
                一键分配
              </button>
            ) : null}
            {state.players.length > 0 ? <button className="secondary-button" onClick={onAddPlayer} disabled={state.players.length >= 20}>
              <Plus size={16} />添加座位
            </button> : null}
          </div>
        </div>
        {state.players.length === 0 ? (
          <GameSetup scriptId={state.scriptId} onStart={onPrepareGame} onExample={onQuickStart} onAddPlayer={onAddPlayer} />
        ) : (
          <div
            className={[
              "grimoire-workbench",
              "mobile-grid",
              seatLayout === "grid" ? "seat-grid" : "seat-circle",
              state.players.length > 10 ? "large" : "",
              state.players.length > 15 ? "crowded" : "",
            ]
              .filter(Boolean)
              .join(" ")}
          >
            <div className="table-stage">
              <div className="seats-toolbar">
                <span>{state.players.length > 15 ? "超过 15 人，请逐个设置角色" : state.players.length < 5 ? `再添加 ${5 - state.players.length} 人可自动配角` : "选择座位，查看与调整角色"}</span>
                <div className="seat-layout-toggle" role="group" aria-label="座位视图">
                  <button aria-label="卡片视图" aria-pressed={seatLayout === "grid"} onClick={() => onSelectLayout("grid")}><LayoutGrid size={16} /></button>
                  <button aria-label="圆桌视图" aria-pressed={seatLayout === "circle"} onClick={() => onSelectLayout("circle")}><Circle size={16} /></button>
                </div>
              </div>
              <div className="grimoire-table">
                <div className="table-center" aria-hidden="true">
                  <span>{currentStageLabel}</span>
                  <strong>
                    {aliveCount}
                    <small> / {state.players.length}</small>
                  </strong>
                </div>
                {state.players.map((player, index) => {
                  const role = getRole(player.roleId);
                  const philosopherAbilityRoleId =
                    getPhilosopherAbilityRoleId(player);
                  const philosopherDrunkNotes =
                    getPhilosopherDrunkNotes(player);
                  const skillRoleId =
                    philosopherAbilityRoleId ||
                    getPlayerVisibleRoleId(
                      player.roleId,
                      player.drunkRoleId,
                    );
                  const angle =
                    (index / state.players.length) * Math.PI * 2 - Math.PI / 2;
                  const radius = state.players.length > 15 ? 42 : 40;
                  const left = 50 + Math.cos(angle) * radius;
                  const top = 50 + Math.sin(angle) * radius;
                  const isSelected = selectedPlayer?.id === player.id;
                  const skillHistory = skillHistoryByPlayer.get(
                    `${player.id}:${skillRoleId}`,
                  ) ?? [];
                  const latestSkill = skillHistory[0];
                  const choiceHistory = skillChoiceHistoryByPlayer.get(
                    `${player.id}:${skillRoleId}`,
                  ) ?? [];
                  const latestChoice = choiceHistory[0];
                  const roleSkillTimeline = Array.from(
                    new Set([
                      ...skillHistory.map((entry) => entry.message.round),
                      ...choiceHistory.map((entry) => entry.message.round),
                    ]),
                  )
                    .sort((left, right) => left - right)
                    .map((round) => {
                      const skillEntry = skillHistory.find(
                        (entry) => entry.message.round === round,
                      );
                      const choiceEntry = choiceHistory.find(
                        (entry) => entry.message.round === round,
                      );
                      const useChoice =
                        Boolean(choiceEntry) &&
                        (!skillEntry ||
                          new Date(
                            choiceEntry?.message.created_at ?? 0,
                          ).getTime() >
                            new Date(
                              skillEntry?.message.created_at ?? 0,
                            ).getTime());
                      return {
                        round,
                        preview: useChoice
                          ? getSeatCardChoicePreview(
                              skillRoleId,
                              choiceEntry?.choice.summary ?? "",
                            )
                          : getSeatCardSkillPreview(
                              skillRoleId,
                              skillEntry?.body ?? "",
                            ),
                        choice: choiceEntry?.choice.summary ?? "",
                        result: skillEntry?.body ?? "",
                      };
                    });
                  const latestInfo = roleSkillTimeline.at(-1) ?? null;
                  const infoPreview = latestInfo
                    ? `${getSkillStageLabel(skillRoleId, latestInfo.round)} · ${latestInfo.preview}`
                    : "";
                  const roleInfoTitle = roleSkillTimeline
                    .map((entry) =>
                      [
                        getSkillStageLabel(skillRoleId, entry.round),
                        entry.choice ? `玩家：${entry.choice}` : "",
                        entry.result ? `上帝：${entry.result}` : "",
                      ]
                        .filter(Boolean)
                        .join("\n"),
                    )
                    .join("\n\n");
                  const redHerring = isFortuneTellerRedHerring(player);
                   const roleStateHistory = getPlayerRoleStateHistory(
                     player,
                     role.id,
                   );
                   const activeStatusMarks = (
                     statusMarksByPlayerId.get(player.id) ?? []
                   ).filter((mark) => mark.kind !== "dead");
                   const poisonedStatus = activeStatusMarks.find(
                     (mark) => mark.kind === "poisoned",
                   );
                   const isPoisoned = Boolean(poisonedStatus);
                   const cardNoteCount =
                     roleSkillTimeline.length +
                     (redHerring ? 1 : 0) +
                     (philosopherAbilityRoleId ? 1 : 0) +
                     philosopherDrunkNotes.length +
                     roleStateHistory.length +
                     (activeStatusMarks.length ? 1 : 0);
                  const cardNoteRows = Math.max(1, cardNoteCount);
                  const cardStyle = {
                    left: `${left}%`,
                    top: `${top}%`,
                    "--card-notes-extra-height": `${Math.max(0, cardNoteRows - 1) * 14}px`,
                  } as CSSProperties;

                  return (
                    <button
                      className={[
                        "table-seat",
                        teamLabels[role.team],
                         player.alive ? "" : "dead",
                         isPoisoned ? "is-poisoned" : "",
                         isSelected ? "selected" : "",
                        cardNoteCount > 0 ? "has-card-notes" : "",
                        state.players.length > 10 ? "dense" : "",
                        state.players.length > 15 ? "very-dense" : "",
                      ]
                        .filter(Boolean)
                        .join(" ")}
                      style={cardStyle}
                      key={player.id}
                      onClick={() => { onSelectPlayer(player.id); setEditorOpen(true); }}
                      aria-label={`${formatSeat(player.seat)}，${getDisplayName(player)}，${role.name}，${player.alive ? "存活" : "死亡"}${activeStatusMarks.length ? `，当前状态：${activeStatusMarks.map((mark) => mark.label).join("、")}` : ""}${redHerring ? `，${fortuneTellerRedHerringNoteBody}` : ""}${roleStateHistory.length ? `，角色状态：${roleStateHistory.map((entry) => `${entry.stage ?? "阶段未记录"} ${entry.body}`).join("；")}` : ""}${infoPreview ? `，已传达信息：${infoPreview}` : ""}`}
                      aria-pressed={isSelected}
                    >
                      {poisonedStatus ? (
                        <span
                          className="table-seat-status-badge is-poisoned"
                          title={poisonedStatus.label}
                        >
                          <Biohazard size={10} />
                          中毒
                        </span>
                      ) : null}
                      <span className="table-role-icon">
                        <RoleIcon
                          roleId={role.id}
                          size={state.players.length > 10 ? 18 : 22}
                        />
                      </span>
                      <span className="table-player-name">{getTableName(player)}</span>
                      <span className="table-role-name">
                        <span className="table-role-name-text">
                          {role.name}
                          {(player.roleId === "drunk" ||
                            player.roleId === "marionette" ||
                            player.roleId === "lunatic") &&
                          player.drunkRoleId
                            ? ` / ${getRole(player.drunkRoleId).name}`
                            : ""}
                        </span>
                        <span className="table-seat-number">
                          {formatSeat(player.seat)}
                        </span>
                      </span>
                       {cardNoteCount > 0 ? (
                         <span className="table-card-notes">
                           {activeStatusMarks.length ? (
                             <span
                               className={`table-card-note is-current-status${isPoisoned ? " is-poisoned" : ""}`}
                               title={`当前状态：${activeStatusMarks.map((mark) => mark.label).join("、")}`}
                             >
                               <strong>当前状态</strong>
                               <span>
                                 {activeStatusMarks
                                   .map((mark) => mark.label)
                                   .join("、")}
                               </span>
                             </span>
                           ) : null}
                           {redHerring ? (
                            <span
                              className="table-card-note is-red-herring"
                              title={fortuneTellerRedHerringNoteBody}
                            >
                              <strong>身份标签</strong>
                              <span>占卜师宿敌</span>
                            </span>
                          ) : null}
                          {philosopherAbilityRoleId ? (
                            <span
                              className="table-card-note is-role-state"
                              title={`哲学家已获得${getRole(philosopherAbilityRoleId).name}的能力`}
                            >
                              <strong>哲学家能力</strong>
                              <span>{getRole(philosopherAbilityRoleId).name}</span>
                            </span>
                          ) : null}
                          {philosopherDrunkNotes.map((entry) => (
                            <span
                              className="table-card-note is-role-state"
                              key={entry.id}
                              title={entry.body}
                            >
                              <strong>醉酒</strong>
                              <span>{entry.body}</span>
                            </span>
                          ))}
                          {roleStateHistory.map((entry) => (
                            <span
                              className="table-card-note is-role-state"
                              key={entry.id}
                              title={(entry.stage ?? "阶段未记录") + " · " + entry.body}
                            >
                              <strong>
                                {entry.stage ?? "角色状态"}
                              </strong>
                              <span>{entry.body}</span>
                            </span>
                          ))}
                          {latestSkill || latestChoice
                            ? roleSkillTimeline.map((entry) => (
                                <span
                                  className="table-card-note"
                                  key={entry.round}
                                  title={roleInfoTitle}
                                >
                                  <strong>
                                    {getSeatCardSkillStageLabel(
                                      skillRoleId,
                                      entry.round,
                                    )}
                                  </strong>
                                  <span>{entry.preview}</span>
                                </span>
                              ))
                            : null}
                        </span>
                      ) : null}
                      {!player.alive ? (
                        <><span className="table-dead-mark" aria-hidden="true" /><span className="seat-dead-label">已死亡</span></>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>

            {selectedPlayer ? (
              <PlayerInspector open={editorOpen} title={`${formatSeat(selectedPlayer.seat)} · 玩家详情`} onClose={() => setEditorOpen(false)}
                onPrevious={() => { const index = state.players.findIndex((player) => player.id === selectedPlayer.id); onSelectPlayer(state.players[(index - 1 + state.players.length) % state.players.length].id); }}
                onNext={() => { const index = state.players.findIndex((player) => player.id === selectedPlayer.id); onSelectPlayer(state.players[(index + 1) % state.players.length].id); }}>
              <PlayerEditor
                key={selectedPlayer.id}
                player={selectedPlayer}
                players={state.players}
                roleOptions={scriptRoles}
                displayName={getDisplayName(selectedPlayer)}
                claimedName={roomPlayersBySeat.get(selectedPlayer.seat)?.is_claimed ? roomPlayersBySeat.get(selectedPlayer.seat)?.name : undefined}
                stageLabel={currentStageLabel}
                messages={nightMessages.filter(
                  (message) => message.player_id === selectedPlayer.id,
                )}
                playerMessages={playerMessages.filter(
                  (message) => message.player_id === selectedPlayer.id,
                )}
                onUpdate={onUpdatePlayer}
                onSetAlive={onSetPlayerAlive}
                onRemove={(id) => { setEditorOpen(false); onRemovePlayer(id); }}
              />
              </PlayerInspector>
            ) : null}
          </div>
        )}
      </section>
    </div>
  );
}

function PlayerEditor({
  player,
  players,
  roleOptions,
  displayName,
  claimedName,
  stageLabel,
  messages,
  playerMessages,
  onUpdate,
  onSetAlive,
  onRemove,
}: {
  player: Player;
  players: Player[];
  roleOptions: RoleDefinition[];
  displayName: string;
  claimedName?: string;
  stageLabel: string;
  messages: NightMessage[];
  playerMessages: PlayerMessage[];
  onUpdate: (id: string, patch: Partial<Player>) => void;
  onSetAlive: (id: string, alive: boolean) => void;
  onRemove: (id: string) => void;
}) {
  const role = getRole(player.roleId);
  const roleSkill = getTroubleBrewingSkill(role.id);
  const roleState = getPlayerRoleState(player, role.id);
  const visibleRoleId = getPlayerVisibleRoleId(
    player.roleId,
    player.drunkRoleId,
  );
  const disguiseRole = player.drunkRoleId
    ? getRole(player.drunkRoleId)
    : null;
  const occupiedDrunkRoleIds = new Set(
    players
      .filter((item) => item.id !== player.id)
      .flatMap((item) => [item.roleId, item.drunkRoleId])
      .filter(Boolean),
  );
  const disguiseConflictsWithActualRole = Boolean(
    disguiseRole &&
      players.some(
        (item) => item.id !== player.id && item.roleId === disguiseRole.id,
      ),
  );
  const [noteDraft, setNoteDraft] = useState("");
  const parsedNoteEntries = parsePlayerNotes(player.notes);
  const systemNoteEntries = parsedNoteEntries.filter((note) =>
    note.id.startsWith("system:"),
  );
  const noteEntries = parsedNoteEntries.filter(
    (note) => !note.id.startsWith("system:"),
  );
  const hasRedHerring = systemNoteEntries.some(
    (note) => note.id === fortuneTellerRedHerringNoteId,
  );
  const serializeEditorNotes = (entries: PlayerNoteEntry[]) =>
    serializePlayerNotes([...systemNoteEntries, ...entries]);
  const messageHistory = [...messages].sort(
    (left, right) =>
      new Date(right.created_at).getTime() -
      new Date(left.created_at).getTime(),
  );
  const fortuneHistory = useMemo(() => {
    if (visibleRoleId !== "fortune-teller") return [];
    const choicesByRound = new Map<
      number,
      {
        message: PlayerMessage;
        choice: NonNullable<
          ReturnType<typeof parsePlayerSkillChoiceMessage>
        >;
      }
    >();
    for (const message of playerMessages) {
      const choice = parsePlayerSkillChoiceMessage(message.body);
      if (!choice || choice.roleId !== visibleRoleId) continue;
      const current = choicesByRound.get(message.round);
      if (
        !current ||
        new Date(message.created_at).getTime() >
          new Date(current.message.created_at).getTime()
      ) {
        choicesByRound.set(message.round, { message, choice });
      }
    }
    const resultsByRound = new Map<
      number,
      { message: NightMessage; body: string }
    >();
    for (const message of messageHistory) {
      if (message.role_id !== visibleRoleId) continue;
      const body = getRoleSkillMessage(message.body);
      if (!body) continue;
      const current = resultsByRound.get(message.round);
      if (
        !current ||
        new Date(message.created_at).getTime() >
          new Date(current.message.created_at).getTime()
      ) {
        resultsByRound.set(message.round, { message, body });
      }
    }
    return Array.from(
      new Set([...choicesByRound.keys(), ...resultsByRound.keys()]),
    )
      .map((round) => {
        const choiceEntry = choicesByRound.get(round) ?? null;
        const resultEntry = resultsByRound.get(round) ?? null;
        const resultIsCurrent =
          Boolean(resultEntry) &&
          (!choiceEntry ||
            new Date(resultEntry?.message.created_at ?? 0).getTime() >=
              new Date(choiceEntry?.message.created_at ?? 0).getTime());
        const targets = choiceEntry
          ? choiceEntry.choice.playerIds
              .map((playerId) =>
                players.find((item) => item.id === playerId),
              )
              .filter((item): item is Player => Boolean(item))
              .map((item) => formatSeat(item.seat))
          : resultEntry
            ? getFortuneTellerSeatsFromResult(resultEntry.body)
            : [];
        return {
          round,
          targets,
          result:
            resultEntry && resultIsCurrent
              ? getFortuneTellerResult(resultEntry.body)
              : { kind: "pending", label: "待回复" as const },
          body: resultEntry && resultIsCurrent ? resultEntry.body : "",
          createdAt:
            choiceEntry &&
            (!resultEntry ||
              new Date(choiceEntry.message.created_at).getTime() >
                new Date(resultEntry.message.created_at).getTime())
              ? choiceEntry.message.created_at
              : resultEntry?.message.created_at ?? "",
        };
      })
      .sort(
        (left, right) =>
          new Date(right.createdAt).getTime() -
          new Date(left.createdAt).getTime(),
      );
  }, [messageHistory, playerMessages, players, visibleRoleId]);
  const addNote = () => {
    const body = noteDraft.trim();
    if (!body) return;
    onUpdate(player.id, {
      notes: serializeEditorNotes([
        {
          id: makeId(),
          body,
          createdAt: new Date().toISOString(),
          stage: stageLabel,
        },
        ...noteEntries,
      ]),
    });
    setNoteDraft("");
  };
  const updateNote = (noteId: string, body: string) => {
    onUpdate(player.id, {
      notes: serializeEditorNotes(
        noteEntries.map((note) =>
          note.id === noteId ? { ...note, body } : note,
        ),
      ),
    });
  };
  const removeNote = (noteId: string) => {
    onUpdate(player.id, {
      notes: serializeEditorNotes(
        noteEntries.filter((note) => note.id !== noteId),
      ),
    });
  };
  const updateRoleState = (body: string) => {
    const noteId = `${roleStateNotePrefix}${role.id}:${stageLabel}`;
    const nextSystemNotes = systemNoteEntries.filter(
      (note) =>
        !(
          isPlayerRoleStateNote(note, role.id) &&
          note.stage === stageLabel
        ),
    );
    onUpdate(player.id, {
      notes: serializePlayerNotes([
        { id: noteId, body, createdAt: new Date().toISOString(), stage: stageLabel },
        ...nextSystemNotes,
        ...noteEntries,
      ]),
    });
  };
  const toggleNoteResolved = (noteId: string) => {
    onUpdate(player.id, {
      notes: serializeEditorNotes(
        noteEntries.map((note) =>
          note.id === noteId ? { ...note, resolved: !note.resolved } : note,
        ),
      ),
    });
  };
  return (
    <aside className={player.alive ? "player-editor" : "player-editor dead"}>
      <div className="player-editor-topline">
        <div>
          <p className="eyebrow">
            {formatSeat(player.seat)}
          </p>
          <h3>{displayName}</h3>
        </div>
        <button
          className={player.alive ? "life-toggle alive" : "life-toggle"}
          onClick={() => onSetAlive(player.id, !player.alive)}
          title={player.alive ? "标记为死亡" : "标记为存活"}
        >
          {player.alive ? <Check size={13} /> : <Skull size={13} />}
          {player.alive ? "存活" : "死亡"}
        </button>
      </div>

      <label className="player-name-editor">
        <span>玩家昵称{claimedName !== undefined ? " · 已入座" : ""}</span>
        <input aria-label={`${formatSeat(player.seat)}昵称`} value={claimedName ?? player.name} readOnly={claimedName !== undefined} maxLength={30} placeholder="输入玩家昵称" onChange={(event) => onUpdate(player.id, { name: event.target.value })} />
      </label>
      <label className="role-select-field">
        <span>角色身份</span>
        <CompactSelect
          value={player.roleId}
          onValueChange={(roleId) => {
            onUpdate(player.id, {
              roleId,
              drunkRoleId:
                roleId === "drunk" ||
                roleId === "marionette" ||
                roleId === "lunatic"
                  ? getDisguiseRoleId(
                      players,
                      player.id,
                      roleOptions,
                      player.drunkRoleId,
                      roleId === "lunatic" ? ["恶魔"] : ["镇民"],
                    )
                  : "",
            });
          }}
          ariaLabel={`${formatSeat(player.seat)}角色`}
        >
          {roleOptions.map((option) => (
            <option value={option.id} key={option.id}>
              {option.name} · {option.team}
            </option>
          ))}
        </CompactSelect>
      </label>

      {player.roleId === "drunk" ||
      player.roleId === "marionette" ||
      player.roleId === "lunatic" ? (
        <label className="drunk-disguise-field">
          <span className="drunk-disguise-icon">
            <RoleIcon roleId={disguiseRole?.id ?? "washerwoman"} size={24} />
          </span>
          <span className="drunk-disguise-copy">
            <strong>
              {player.roleId === "drunk"
                ? "酒鬼展示身份"
                : player.roleId === "marionette"
                  ? "提线木偶展示身份"
                  : "疯子展示身份"}
            </strong>
            <small>
              玩家只会看到这个{player.roleId === "lunatic" ? "恶魔" : "镇民"}身份
            </small>
          </span>
          <CompactSelect
            value={player.drunkRoleId}
            onValueChange={(drunkRoleId) => onUpdate(player.id, { drunkRoleId })}
            ariaLabel={`${formatSeat(player.seat)} ${
              player.roleId === "drunk"
                ? "酒鬼"
                : player.roleId === "marionette"
                  ? "提线木偶"
                  : "疯子"
            }展示身份`}
          >
            {roleOptions
              .filter((option) =>
                player.roleId === "lunatic"
                  ? option.team === "恶魔"
                  : option.team === "镇民",
              )
              .map((option) => (
                <option
                  value={option.id}
                  key={option.id}
                  disabled={
                    occupiedDrunkRoleIds.has(option.id) &&
                    option.id !== player.drunkRoleId
                  }
                >
                  {option.name}
                </option>
              ))}
          </CompactSelect>
          {player.roleId !== "lunatic" && disguiseConflictsWithActualRole ? (
            <span className="drunk-disguise-warning">
              该展示身份已经在场，请更换一个不在本局的{player.roleId === "drunk" ? "镇民" : "善良"}身份
            </span>
          ) : null}
        </label>
      ) : null}

      <div className={`selected-role-summary ${teamLabels[role.team]}`}>
        <span className="selected-role-icon">
          <RoleIcon roleId={role.id} size={20} />
        </span>
        <div>
          <strong>{role.name}</strong>
          <small>{role.team}</small>
          <p>{role.short}</p>
          {(player.roleId === "drunk" ||
            player.roleId === "marionette" ||
            player.roleId === "lunatic") &&
          disguiseRole ? (
            <span className="drunk-host-summary">
              玩家看到：{disguiseRole.name} · {disguiseRole.short}
            </span>
          ) : null}
        </div>
      </div>
      {roleSkill ? (
        <section className="role-ability-panel">
          <div className="role-ability-heading">
            <span>{roleSkill.phase}</span>
            <strong>角色技能交互</strong>
          </div>
          <p>{roleSkill.interaction}</p>
          <small>{roleSkill.hostHint}</small>
          {roleSkill.trackerOptions?.length ? (
            role.id === "slayer" ? (
              <div className="role-state-options slayer-state-controls">
                <button
                  className={
                    roleState?.body === "能力未使用" ? "active" : ""
                  }
                  onClick={() => updateRoleState("能力未使用")}
                >
                  能力未使用
                </button>
                <label>
                  <span>已使用</span>
                  <CompactSelect
                    value={
                      players.find(
                        (item) =>
                          roleState?.body ===
                          `已使用 · ${formatSeat(item.seat)}`,
                      )?.id ?? ""
                    }
                    onValueChange={(targetId) => {
                      const target = players.find(
                        (item) => item.id === targetId,
                      );
                      if (target) {
                        updateRoleState(`已使用 · ${formatSeat(target.seat)}`);
                      }
                    }}
                    ariaLabel="选择杀手技能目标"
                  >
                    <option value="">选择目标座位</option>
                    {[...players]
                      .sort((left, right) => left.seat - right.seat)
                      .map((target) => (
                        <option value={target.id} key={target.id}>
                          {formatSeat(target.seat)} · {target.name || "待入座"}
                        </option>
                      ))}
                  </CompactSelect>
                </label>
              </div>
            ) : (
              <div className="role-state-options">
                {roleSkill.trackerOptions.map((option) => (
                  <button
                    className={roleState?.body === option ? "active" : ""}
                    key={option}
                    onClick={() => updateRoleState(option)}
                  >
                    {option}
                  </button>
                ))}
              </div>
            )
          ) : null}
          {roleState ? (
            <div className="role-state-current">
              <Check size={13} />
              <span>{roleState.body}</span>
              <small>{roleState.stage ?? "阶段未记录"}</small>
            </div>
          ) : null}
        </section>
      ) : null}
      {hasRedHerring ? (
        <div className="fortune-red-herring-banner">
          <Target size={15} />
          <div>
            <strong>占卜师宿敌</strong>
            <span>该玩家在占卜师能力中始终被视为恶魔</span>
          </div>
        </div>
      ) : null}

      {fortuneHistory.length ? (
        <section className="fortune-history-section">
          <div className="player-history-heading">
            <div>
              <span>占卜记录</span>
              <small>每晚选择与上帝回复</small>
            </div>
            <strong>{fortuneHistory.length}</strong>
          </div>
          <div className="fortune-history-list">
            {fortuneHistory.map((entry) => (
              <article className="fortune-history-item" key={entry.round}>
                <div className="fortune-history-topline">
                  <strong>{getGameStageLabel("夜晚", entry.round)}</strong>
                  <span className={`fortune-history-result ${entry.result.kind}`}>
                    {entry.result.label}
                  </span>
                </div>
                <p>
                  <Target size={12} />
                  <span>
                    查验{" "}
                    {entry.targets.length
                      ? entry.targets.join(" + ")
                      : "对象未记录"}
                  </span>
                </p>
                {entry.body ? <small>{entry.body}</small> : null}
              </article>
            ))}
          </div>
        </section>
      ) : null}

      <section className="player-notes-section">
        <div className="player-notes-heading">
          <span>主持人私密备注 · {stageLabel}</span>
          <strong>{noteEntries.length}</strong>
        </div>
        <div className="player-note-composer">
          <textarea
            value={noteDraft}
            onChange={(event) => setNoteDraft(event.target.value)}
            onKeyDown={(event) => {
              if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
                event.preventDefault();
                addNote();
              }
            }}
            placeholder="新增一条状态或事件备注…"
            maxLength={500}
            rows={2}
          />
          <div>
            <span>{noteDraft.length}/500</span>
            <button
              className="secondary-button player-note-add"
              onClick={addNote}
              disabled={!noteDraft.trim()}
            >
              <Plus size={14} />
              添加备注
            </button>
          </div>
        </div>
        {noteEntries.length ? (
          <div className="player-note-list">
            {noteEntries.map((note, index) => (
              <article
                className={note.resolved ? "player-note-item resolved" : "player-note-item"}
                key={note.id}
              >
                <div className="player-note-meta">
                  <span className="player-note-stage">
                    {note.stage ?? "阶段未记录"}
                    {note.resolved ? " · 已处理" : ""}
                  </span>
                  {note.createdAt ? (
                    <time>
                      {new Date(note.createdAt).toLocaleString("zh-CN", {
                        month: "numeric",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </time>
                  ) : (
                    <time>原有备注</time>
                  )}
                  <button
                    className="player-note-resolve"
                    onClick={() => toggleNoteResolved(note.id)}
                    title={note.resolved ? "恢复为有效备注" : "标记为已处理"}
                    aria-label={note.resolved ? "恢复这条备注" : "处理这条备注"}
                  >
                    {note.resolved ? <RotateCcw size={12} /> : <Check size={13} />}
                  </button>
                  <button
                    onClick={() => removeNote(note.id)}
                    title="删除这条备注"
                    aria-label={`删除备注 ${noteEntries.length - index}`}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
                <textarea
                  value={note.body}
                  onChange={(event) => updateNote(note.id, event.target.value)}
                  aria-label={`备注 ${noteEntries.length - index}`}
                  rows={1}
                />
              </article>
            ))}
          </div>
        ) : (
          <div className="player-note-empty">还没有角色备注</div>
        )}
      </section>

      <section className="player-message-history">
        <div className="player-history-heading">
          <div>
            <span>已传达信息</span>
            <small>发送给此座位的历史记录</small>
          </div>
          <strong>{messageHistory.length}</strong>
        </div>
        {messageHistory.length ? (
          <div className="player-history-list">
            {messageHistory.map((message) => {
              const messageRole = getRole(message.role_id);
              const skillBody = getRoleSkillMessage(message.body);
              return (
                <article className="player-history-item" key={message.id}>
                  <div>
                    <strong>
                      {getGameStageLabel("夜晚", message.round)}
                      {skillBody ? " · 技能" : ""}
                    </strong>
                    <span>{messageRole.name}</span>
                    <time>
                      {new Date(message.created_at).toLocaleString("zh-CN", {
                        month: "numeric",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </time>
                  </div>
                  <p>{getNightMessageDisplayBody(message.body)}</p>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="player-history-empty">
            还没有向该玩家传达过信息
          </div>
        )}
      </section>

      <div className="player-editor-actions">
        <button
          className="remove-player-button"
          onClick={() => {
            if (window.confirm(`移除${formatSeat(player.seat)}？后续座位将重新编号。`)) {
              onRemove(player.id);
            }
          }}
          title="移除玩家"
          aria-label={`移除${formatSeat(player.seat)}`}
        >
          <Trash2 size={16} />移除此座位
        </button>
      </div>
    </aside>
  );
}

type SkillResultConfirmation = {
  title: string;
  recipient: string;
  sendLines: string[];
  judgement: string;
  baseline: string;
  issueLines: string[];
  caveatLines: string[];
  mismatch: boolean;
  resolve: (confirmed: boolean) => void;
};

function HostDayAbilitiesPanel({
  state,
  room,
  roomPlayers,
  playerMessages,
  nightMessages,
  abilityDisabledPlayerIds,
  onSendMessage,
  onSetPlayerAlive,
}: {
  state: GameState;
  room: SharedRoom | null;
  roomPlayers: PublicRoomPlayer[];
  playerMessages: PlayerMessage[];
  nightMessages: NightMessage[];
  abilityDisabledPlayerIds: ReadonlySet<string>;
  onSendMessage: (message: {
    playerId: string;
    roleId: string;
    body: string;
  }) => Promise<void>;
  onSetPlayerAlive: (playerId: string, alive: boolean) => Promise<boolean>;
}) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const roomPlayersById = new Map(roomPlayers.map((player) => [player.id, player]));
  const dayRoles = new Set(["slayer", "moonchild", "klutz"]);
  const entries = state.players
    .map((player) => {
      const roleId =
        getPhilosopherAbilityRoleId(player) ||
        getPlayerVisibleRoleId(player.roleId, player.drunkRoleId);
      return { player, roleId, role: getRole(roleId) };
    })
    .filter(({ roleId }) => dayRoles.has(roleId));

  const latestChoiceFor = (playerId: string, roleId: string) =>
    [...playerMessages]
      .filter(
        (message) =>
          message.player_id === playerId && message.round === state.round,
      )
      .sort(
        (left, right) =>
          new Date(right.created_at).getTime() -
          new Date(left.created_at).getTime(),
      )
      .map((message) => parsePlayerSkillChoiceMessage(message.body))
      .find((choice) => choice?.roleId === roleId) ?? null;

  const resolveChoice = async (player: Player, roleId: string) => {
    const choice = latestChoiceFor(player.id, roleId);
    const target = state.players.find(
      (candidate) => candidate.id === choice?.playerIds[0],
    );
    if (!choice || !target || !room || busy) return;
    const targetRole = getRole(target.roleId);
    const shownAbilityHasEffect =
      player.roleId !== "drunk" &&
      player.roleId !== "marionette" &&
      !abilityDisabledPlayerIds.has(player.id);
    setBusy(true);
    setNotice("");
    try {
      if (roleId === "slayer") {
        const isDemon = targetRole.team === "恶魔";
        const canRegisterAsDemon = target.roleId === "recluse";
        if (
          !window.confirm(
            `${choice.summary}\n实际身份：${targetRole.name}\n${
              isDemon
                ? "应被杀手能力击杀。"
                : canRegisterAsDemon
                  ? "陌客可登记为恶魔，由上帝决定是否击杀。"
                  : "不应被杀手能力击杀。"
            }\n确认记录本次射击？`,
          )
        ) return;
        const shouldKill = shownAbilityHasEffect &&
          (isDemon ||
            (canRegisterAsDemon &&
              window.confirm("是否将陌客登记为恶魔并标记死亡？选择取消则记录为未命中。")));
        await onSendMessage({
          playerId: player.id,
          roleId,
          body: buildRoleSkillMessage(
            `${choice.summary}：${shouldKill ? "命中并死亡" : shownAbilityHasEffect ? "未命中恶魔" : "能力失效，目标未死亡"}`,
          ),
        });
        if (shouldKill && target.alive) {
          await onSetPlayerAlive(target.id, false);
        }
        setNotice(
          shouldKill
            ? `${formatSeat(target.seat)}已因杀手能力死亡`
            : shownAbilityHasEffect
              ? `${formatSeat(target.seat)}不应因杀手能力死亡`
              : `${formatSeat(player.seat)}当前能力失效，目标未死亡`,
        );
        return;
      }
      const actualGood = ["镇民", "外来者"].includes(targetRole.team);
      const canBeGood = canRegisterAsGood(target.roleId, targetRole.team);
      const canBeEvil = canRegisterAsEvil(target.roleId, targetRole.team);
      const result = roleId === "moonchild"
        ? !shownAbilityHasEffect
          ? "能力失效，目标今晚不会因此死亡"
          : canBeGood
          ? "目标可登记为善良，今晚应死亡"
          : "目标不能登记为善良，不会因此死亡"
        : !shownAbilityHasEffect
          ? "能力失效，不会导致阵营落败"
          : canBeEvil
          ? "目标可登记为邪恶，呆瓜阵营可能落败"
          : "目标不能登记为邪恶，游戏继续";
      if (!window.confirm(`${choice.summary}\n实际阵营：${actualGood ? "善良" : "邪恶"}\n规则判断：${result}\n${roleId === "moonchild" ? "只确认选择，不向月之子透露目标阵营；能力将在夜晚结算。" : "确认发送给玩家？"}`)) return;
      await onSendMessage({
        playerId: player.id,
        roleId,
        body: buildRoleSkillMessage(
          roleId === "moonchild"
            ? `${choice.summary}：选择已记录，等待夜晚结算`
            : `${choice.summary}：${result}`,
        ),
      });
      setNotice(result);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="host-voting-page">
      <div className="panel-heading host-voting-heading">
        <div><p className="eyebrow">DAY ABILITIES · 第 {state.round} 天</p><h2>白天角色技能</h2></div>
        <Target size={22} />
      </div>
      {entries.length ? (
        <div className="nomination-list host">
          {entries.map(({ player, roleId, role }) => {
            const choice = latestChoiceFor(player.id, roleId);
            const used = nightMessages.some(
              (message) =>
                message.player_id === player.id &&
                message.role_id === roleId &&
                Boolean(getRoleSkillMessage(message.body)),
            );
            const claimed = roomPlayersById.get(player.id)?.is_claimed;
            return (
              <article className="nomination-card closed" key={`${player.id}-${roleId}`}>
                <div className="nomination-route">
                  <span>{formatSeat(player.seat)} · {role.name}</span>
                  <strong>{choice?.summary ?? "等待玩家提交选择"}</strong>
                </div>
                <button
                  className="primary-button"
                  disabled={!choice || !claimed || busy || used}
                  onClick={() => void resolveChoice(player, roleId)}
                >
                  <Check size={15} />{used ? "本日已结算" : "校验并结算"}
                </button>
              </article>
            );
          })}
        </div>
      ) : <div className="voting-inline-notice">当前在场角色没有需要在白天由上帝结算的主动技能</div>}
      {notice ? <div className="voting-inline-notice">{notice}</div> : null}
    </section>
  );
}
function NightPanel({
  state,
  nightActions,
  currentAction,
  currentRole,
  room,
  roomPlayers,
  nightMessages,
  playerMessages,
  nominations,
  unreadPlayerMessages,
  nightActionContext,
  onUpdate,
  onSetPlayerAlive,
  onChangeNight,
  onSelectNight,
  onReadPlayerMessages,
  onSendMessage,
}: {
  state: GameState;
  nightActions: ReturnType<typeof getNightActions>;
  currentAction: ReturnType<typeof getNightActions>[number] | undefined;
  currentRole: ReturnType<typeof getRole> | null;
  room: SharedRoom | null;
  roomPlayers: PublicRoomPlayer[];
  nightMessages: NightMessage[];
  playerMessages: PlayerMessage[];
  nominations: Nomination[];
  unreadPlayerMessages: PlayerMessage[];
  nightActionContext: NonNullable<Parameters<typeof getNightActions>[4]>;
  onUpdate: (patch: Partial<GameState>) => void;
  onSetPlayerAlive: (playerId: string, alive: boolean) => Promise<boolean>;
  onChangeNight: (offset: number) => void;
  onSelectNight: (index: number) => void;
  onReadPlayerMessages: (playerId: string) => void;
  onSendMessage: (message: {
    playerId: string;
    roleId: string;
    body: string;
  }) => Promise<void>;
}) {
  const nightListRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const list = nightListRef.current;
    const active = list?.querySelector<HTMLElement>(".night-row.active");
    if (list && active && list.scrollWidth > list.clientWidth) {
      list.scrollLeft += active.getBoundingClientRect().left - list.getBoundingClientRect().left - 8;
    }
  }, [state.nightIndex]);
  const [targetPlayerId, setTargetPlayerId] = useState("");
  const [messageBody, setMessageBody] = useState("");
  const [sendingMode, setSendingMode] = useState<
    "message" | "skill" | null
  >(null);
  const [skillTargets, setSkillTargets] = useState({
    first: "",
    second: "",
  });
  const [skillRoleId, setSkillRoleId] = useState("");
  const [singleSkillTargetId, setSingleSkillTargetId] = useState("");
  const [revealedSkillRoleId, setRevealedSkillRoleId] = useState("");
  const [librarianNoOutsider, setLibrarianNoOutsider] = useState(false);
  const [chefResult, setChefResult] = useState(0);
  const [oracleResultDraft, setOracleResultDraft] = useState(0);
  const [sendError, setSendError] = useState("");
  const [impSuccessorPlayerId, setImpSuccessorPlayerId] = useState("");
  const [scarletDemonRoleId, setScarletDemonRoleId] = useState("");
  const [vigormortisKillConfirmed, setVigormortisKillConfirmed] =
    useState(false);
  const [registerSpyAsTownsfolkForAdjacency, setRegisterSpyAsTownsfolkForAdjacency] =
    useState(false);
  const [godfatherOutsiderRoleIds, setGodfatherOutsiderRoleIds] = useState<
    string[]
  >([]);
  const [sendingBluffs, setSendingBluffs] = useState(false);
  const [demonBluffRoleIds, setDemonBluffRoleIds] = useState<string[]>([]);
  const [skillResultConfirmation, setSkillResultConfirmation] =
    useState<SkillResultConfirmation | null>(null);
  const timelineRef = useRef<HTMLDivElement>(null);
  const lastAutomaticSkillKeyRef = useRef("");
  const sending = sendingMode !== null || sendingBluffs;
  const isMinionInfoAction = currentAction?.id === "minion-info";
  const isDemonInfoAction = currentAction?.id === "demon-info";
  const currentStageLabel = getGameStageLabel(state.phase, state.round);
  const isNodashiiFirstNight =
    currentRole?.id === "nodashii" && state.round <= 1;
  const nightStatusByPlayerId = useMemo(
    () =>
      getNightStatusMarksForPlayers(
        state.players,
        nightMessages,
        state.round,
      ),
    [nightMessages, state.players, state.round],
  );
  const nightAbilityDisabledPlayerIds = useMemo(
    () =>
      new Set(
        state.players
          .filter(
            (player) =>
              getPhilosopherAbilityState(player)?.hasAbilityEffect === false ||
              (nightStatusByPlayerId.get(player.id) ?? []).some(
                (mark) => mark.kind === "poisoned" || mark.kind === "drunk",
              ),
          )
          .map((player) => player.id),
      ),
    [nightStatusByPlayerId, state.players],
  );
  const vortoxActive = isVortoxActive(
    state.players,
    nightAbilityDisabledPlayerIds,
  );
  const poisonedPlayerStatuses = state.players.flatMap((player) => {
    const mark = (nightStatusByPlayerId.get(player.id) ?? []).find(
      (status) => status.kind === "poisoned",
    );
    return mark ? [{ player, mark }] : [];
  });
  const rolePlayers = useMemo(
    () =>
      currentRole
        ? currentAction?.isPhilosopherAbility && currentAction.playerId
          ? state.players.filter(
              (player) => player.id === currentAction.playerId,
            )
          : state.players.filter(
              (player) =>
                currentRole.id === "marionette"
                  ? player.roleId === "marionette"
                  : getPlayerVisibleRoleId(
                      player.roleId,
                      player.drunkRoleId,
                    ) === currentRole.id,
            )
        : [],
    [currentAction?.isPhilosopherAbility, currentAction?.playerId, currentRole, state.players],
  );
  const roomPlayersById = useMemo(
    () => new Map(roomPlayers.map((player) => [player.id, player])),
    [roomPlayers],
  );
  const firstNightDemonPlayers = useMemo(
    () =>
      state.players
        .filter((player) => getRole(player.roleId).team === "恶魔")
        .sort((left, right) => left.seat - right.seat),
    [state.players],
  );
  const firstNightMinionPlayers = useMemo(
    () =>
      state.players
        .filter((player) => getRole(player.roleId).team === "爪牙")
        .sort((left, right) => left.seat - right.seat),
    [state.players],
  );
  const firstNightAwakeMinionPlayers = useMemo(
    () =>
      firstNightMinionPlayers.filter(
        (player) => player.roleId !== "marionette",
      ),
    [firstNightMinionPlayers],
  );
  const firstNightMagicianPlayers = useMemo(
    () => state.players.filter((player) => player.roleId === "magician"),
    [state.players],
  );
  const firstNightLunaticPlayers = useMemo(
    () => state.players.filter((player) => player.roleId === "lunatic"),
    [state.players],
  );
  const demonIdentitySummary =
    firstNightMagicianPlayers.length
      ? [...firstNightDemonPlayers, ...firstNightMagicianPlayers]
          .sort((left, right) => left.seat - right.seat)
          .map((player) => formatSeat(player.seat))
          .join("、") + "（其中一人是魔术师）"
      : firstNightDemonPlayers.map(formatSeatRoleIdentity).join("、") || "未找到";
  const awakeMinionIdentitySummary =
    firstNightAwakeMinionPlayers.map(formatSeatRoleIdentity).join("、") || "无";
  const demonMinionInfoBody = (firstNightMagicianPlayers.length
    ? `爪牙候选：${[...firstNightMinionPlayers, ...firstNightMagicianPlayers]
        .sort((left, right) => left.seat - right.seat)
        .map((player) => formatSeat(player.seat))
        .join("、")}（其中一人是魔术师）`
    : `爪牙身份：${
        firstNightMinionPlayers.map(formatSeatRoleIdentity).join("、") || "无"
      }`) +
    (firstNightLunaticPlayers.length
      ? `；疯子身份：${firstNightLunaticPlayers.map((player) => formatSeat(player.seat)).join("、")}`
      : "");
  const selectedPlayer = rolePlayers.find(
    (player) => player.id === targetPlayerId,
  );
  const previousDevilsAdvocateTargetId = useMemo(
    () =>
      currentRole?.id === "devils-advocate" && selectedPlayer
        ? getPreviousRoleTargetPlayerId(
            state.players,
            nightMessages,
            selectedPlayer.id,
            "devils-advocate",
            state.round,
          )
        : null,
    [currentRole?.id, nightMessages, selectedPlayer, state.players, state.round],
  );
  const isLunaticDemonInfo = Boolean(
    isDemonInfoAction && selectedPlayer?.roleId === "lunatic",
  );
  const selectedPlayerHasNoShownAbility = Boolean(
    selectedPlayer &&
      (selectedPlayer.roleId === "drunk" ||
        selectedPlayer.roleId === "marionette" ||
        selectedPlayer.roleId === "lunatic" ||
        getPhilosopherAbilityState(selectedPlayer)?.hasAbilityEffect === false),
  );
  const philosopherAbilityJustAcquired = Boolean(
    currentAction?.isPhilosopherAbility &&
      selectedPlayer &&
      getPhilosopherAbilityState(selectedPlayer)?.note.stage === currentStageLabel,
  );
  const selectedRoomPlayer = selectedPlayer
    ? roomPlayersById.get(selectedPlayer.id)
    : undefined;
  const impSuccessorCandidates = useMemo(
    () => {
      const candidates = state.players.filter(
        (player) =>
          player.alive &&
          player.id !== selectedPlayer?.id &&
          getRole(player.roleId).team === "爪牙",
      );
      const activeScarletWoman = candidates.find((player) => {
        if (player.roleId !== "scarlet-woman") return false;
        return !(nightStatusByPlayerId.get(player.id) ?? []).some(
          (mark) => mark.kind === "poisoned" || mark.kind === "drunk",
        );
      });
      return activeScarletWoman &&
        state.players.filter((player) => player.alive).length >= 5
        ? [activeScarletWoman]
        : candidates;
    },
    [nightStatusByPlayerId, selectedPlayer?.id, state.players],
  );
  const scriptDemonRoles = useMemo(
    () => getScriptRoles(state.scriptId).filter((role) => role.team === "恶魔"),
    [state.scriptId],
  );
  const deadDemonPlayers = useMemo(
    () =>
      state.players.filter(
        (player) => !player.alive && getRole(player.roleId).team === "恶魔",
      ),
    [state.players],
  );
    const availableDemonBluffRoles = useMemo(() => {
    const assignedRoleIds = new Set(
      state.players.map((player) => player.roleId),
    );
    return getScriptRoles(state.scriptId).filter(
      (role) =>
        (role.team === "镇民" || role.team === "外来者") &&
        !assignedRoleIds.has(role.id),
    );
  }, [state.players, state.scriptId]);
  const assignedRoleSignature = useMemo(
    () =>
      [...state.players]
        .sort((left, right) => left.seat - right.seat)
        .map((player) => `${player.seat}:${player.roleId}`)
        .join("|"),
    [state.players],
  );
  const demonBluffStorageKey = room
    ? `xueran-demon-bluffs-${room.id}`
    : "";
  const demonBluffsAvailable =
    isDemonInfoAction &&
    !isLunaticDemonInfo &&
    state.round <= 1 &&
    Boolean(selectedPlayer);
  const chooseRandomBluffs = useCallback(
    (excludedSignature = "") => {
      const shuffled = [...availableDemonBluffRoles].sort(
        () => Math.random() - 0.5,
      );
      let nextRoleIds = shuffled.slice(0, 3).map((role) => role.id);
      if (
        availableDemonBluffRoles.length > 3 &&
        getDemonBluffSignature(nextRoleIds) === excludedSignature
      ) {
        nextRoleIds = [
          ...nextRoleIds.slice(0, 2),
          shuffled.find((role) => !nextRoleIds.includes(role.id))!.id,
        ];
      }
      return nextRoleIds;
    },
    [availableDemonBluffRoles],
  );
  const persistDemonBluffs = useCallback(
    (roleIds: string[]) => {
      setDemonBluffRoleIds(roleIds);
      if (!demonBluffStorageKey) return;
      localStorage.setItem(
        demonBluffStorageKey,
        JSON.stringify({ assignedRoleSignature, roleIds }),
      );
    },
    [assignedRoleSignature, demonBluffStorageKey],
  );
  const currentSkillDefinition =
    currentRole && !isDemonInfoAction && !isMinionInfoAction
      ? getTroubleBrewingSkill(currentRole.id)
      : null;
  const firstNightTargetSkillLocked = Boolean(
    state.phase === "夜晚" &&
      state.round <= 1 &&
      currentSkillDefinition?.playerChoice &&
      !currentSkillDefinition.playerChoice.allowFirstNight,
  );
  const selectedPlayerName = selectedPlayer
    ? selectedRoomPlayer?.name ||
      formatSeat(selectedPlayer.seat)
    : "玩家";

  useEffect(() => {
    const preferredPlayerId =
      currentAction?.playerId &&
      rolePlayers.some((player) => player.id === currentAction.playerId)
        ? currentAction.playerId
        : rolePlayers[0]?.id ?? "";
    if (targetPlayerId !== preferredPlayerId) {
      setTargetPlayerId(preferredPlayerId);
    }
    setSendError("");
  }, [currentAction?.playerId, rolePlayers, targetPlayerId]);

  useEffect(() => {
    if (
      !demonBluffsAvailable ||
      availableDemonBluffRoles.length < 3
    ) {
      setDemonBluffRoleIds([]);
      return;
    }
    try {
      const saved = JSON.parse(
        localStorage.getItem(demonBluffStorageKey) ?? "null",
      ) as { assignedRoleSignature?: string; roleIds?: unknown } | null;
      const savedRoleIds = Array.isArray(saved?.roleIds)
        ? saved.roleIds.filter(
            (roleId): roleId is string => typeof roleId === "string",
          )
        : [];
      const availableRoleIds = new Set(
        availableDemonBluffRoles.map((role) => role.id),
      );
      if (
        saved?.assignedRoleSignature === assignedRoleSignature &&
        savedRoleIds.length === 3 &&
        new Set(savedRoleIds).size === 3 &&
        savedRoleIds.every((roleId) => availableRoleIds.has(roleId))
      ) {
        setDemonBluffRoleIds(savedRoleIds);
        return;
      }
    } catch {
      // Invalid local drafts are replaced below.
    }
    persistDemonBluffs(chooseRandomBluffs());
  }, [
    assignedRoleSignature,
    availableDemonBluffRoles,
    chooseRandomBluffs,
    demonBluffStorageKey,
    demonBluffsAvailable,
    persistDemonBluffs,
  ]);

  const sentDemonBluffSignatures = useMemo(
    () =>
      new Set(
        nightMessages
          .filter(
            (message) =>
              Boolean(selectedPlayer) && message.player_id === selectedPlayer?.id,
          )
          .map((message) => parseDemonBluffMessage(message.body))
          .filter((roleIds): roleIds is string[] => Boolean(roleIds))
          .map(getDemonBluffSignature),
      ),
    [nightMessages, selectedPlayer],
  );
  const currentDemonBluffSignature =
    demonBluffRoleIds.length === 3
      ? getDemonBluffSignature(demonBluffRoleIds)
      : "";
  const demonBluffsAlreadySent =
    Boolean(currentDemonBluffSignature) &&
    sentDemonBluffSignatures.has(currentDemonBluffSignature);
  const demonMinionInfoAlreadySent = Boolean(
    selectedPlayer &&
      nightMessages.some(
        (message) =>
          message.player_id === selectedPlayer.id &&
          message.round === state.round &&
          message.body === demonMinionInfoBody,
      ),
  );
  const demonInfoAlreadySent =
    demonBluffsAlreadySent && demonMinionInfoAlreadySent;

  const replaceDemonBluff = (index: number, nextRoleId?: string) => {
    const otherRoleIds = demonBluffRoleIds.filter(
      (_, roleIndex) => roleIndex !== index,
    );
    const candidates = availableDemonBluffRoles.filter(
      (role) =>
        !otherRoleIds.includes(role.id) &&
        (nextRoleId || role.id !== demonBluffRoleIds[index]),
    );
    const replacement =
      nextRoleId ??
      candidates[Math.floor(Math.random() * candidates.length)]?.id;
    if (!replacement || otherRoleIds.includes(replacement)) return;
    persistDemonBluffs(
      demonBluffRoleIds.map((roleId, roleIndex) =>
        roleIndex === index ? replacement : roleId,
      ),
    );
  };

  const redHerringCandidates = useMemo(
    () =>
      state.players.filter((player) => {
        const team = getRole(player.roleId).team;
        return team === "镇民" || team === "外来者";
      }),
    [state.players],
  );
  const fortuneTellerCandidates = useMemo(
    () => state.players,
    [state.players],
  );
  const singleTargetCandidates = useMemo(() => {
    if (!currentRole) return [];
    const playerChoice = getTroubleBrewingSkill(currentRole.id)?.playerChoice;
    const excludesSelf = Boolean(playerChoice?.excludeSelf);
    const requiresAlive = Boolean(
      playerChoice?.aliveOnly || currentRole.id === "gossip",
    );
    const executedPlayer = state.players.find(
      (player) => player.id === nightActionContext.executedPlayerId,
    );
    const pool = currentRole.id === "undertaker"
      ? executedPlayer
        ? [executedPlayer]
        : []
      : state.players;
    return pool.filter((player) => {
      if (excludesSelf && player.id === targetPlayerId) return false;
      if (requiresAlive && !player.alive) return false;
      if (
        currentRole.id === "devils-advocate" &&
        player.id === previousDevilsAdvocateTargetId
      ) return false;
      return true;
    });
  }, [currentRole, nightActionContext.executedPlayerId, previousDevilsAdvocateTargetId, state.players, targetPlayerId]);
  const grandchildCandidates = useMemo(
    () =>
      state.players.filter((player) => {
        const role = getRole(player.roleId);
        return canRegisterAsGood(player.roleId, role.team);
      }),
    [state.players],
  );
  const scriptOutsiderRoles = useMemo(
    () => getScriptRoles(state.scriptId).filter((role) => role.team === "外来者"),
    [state.scriptId],
  );
  const actualOutsiderRoleIds = useMemo(
    () =>
      [...new Set(
        state.players
          .filter((player) => getRole(player.roleId).team === "外来者")
          .map((player) => player.roleId),
      )],
    [state.players],
  );
  const calculatedChefResult = useMemo(() => {
    const orderedPlayers = [...state.players].sort(
      (left, right) => left.seat - right.seat,
    );
    if (orderedPlayers.length < 2) return 0;
    const isEvil = (player: Player) => {
      const team = getRole(player.roleId).team;
      return team === "爪牙" || team === "恶魔";
    };
    if (orderedPlayers.length === 2) {
      return isEvil(orderedPlayers[0]) && isEvil(orderedPlayers[1]) ? 1 : 0;
    }
    return orderedPlayers.reduce((total, player, index) => {
      const nextPlayer =
        orderedPlayers[(index + 1) % orderedPlayers.length];
      return total + (isEvil(player) && isEvil(nextPlayer) ? 1 : 0);
    }, 0);
  }, [state.players]);
  const chefResultOptions = useMemo(
    () => getChefResultOptions(state.players, getRole),
    [state.players],
  );
  const empathNeighbors = useMemo(() => {
    if (currentRole?.id !== "empath" || !selectedPlayer) return [];
    const orderedPlayers = [...state.players].sort(
      (left, right) => left.seat - right.seat,
    );
    const empathIndex = orderedPlayers.findIndex(
      (player) => player.id === selectedPlayer.id,
    );
    if (empathIndex < 0 || orderedPlayers.length < 2) return [];
    const neighbors: Player[] = [];
    for (const direction of [-1, 1]) {
      for (let distance = 1; distance < orderedPlayers.length; distance += 1) {
        const index =
          (empathIndex + direction * distance + orderedPlayers.length) %
          orderedPlayers.length;
        const candidate = orderedPlayers[index];
        if (!candidate.alive) continue;
        if (!neighbors.some((player) => player.id === candidate.id)) {
          neighbors.push(candidate);
        }
        break;
      }
    }
    return neighbors;
  }, [currentRole?.id, selectedPlayer, state.players]);
  const calculatedEmpathResult = empathNeighbors.filter((player) =>
    ["爪牙", "恶魔"].includes(getRole(player.roleId).team),
  ).length;
  const empathResultOptions = useMemo(
    () =>
      getPossibleEvilCounts(empathNeighbors, (player) => ({
        roleId: player.roleId,
        team: getRole(player.roleId).team,
      })),
    [empathNeighbors],
  );
  const oracleAssessment = useMemo(
    () =>
      assessOracleResult(
        state.players.map((player) => {
          const role = getRole(player.roleId);
          return {
            alive: player.alive,
            roleId: player.roleId,
            roleName: role.name,
            seat: player.seat,
            team: role.team,
          };
        }),
      ),
    [state.players],
  );
  useEffect(() => {
    if (currentRole?.id === "oracle") {
      setOracleResultDraft(oracleAssessment.trueEvilCount);
    }
  }, [currentRole?.id, oracleAssessment.trueEvilCount, targetPlayerId]);
  useEffect(() => {
    if (currentRole?.id !== "scarlet-woman") return;
    const preferredRoleId = deadDemonPlayers.at(-1)?.roleId;
    if (preferredRoleId && preferredRoleId !== scarletDemonRoleId) {
      setScarletDemonRoleId(preferredRoleId);
      return;
    }
    if (!scriptDemonRoles.some((role) => role.id === scarletDemonRoleId)) {
      setScarletDemonRoleId(scriptDemonRoles[0]?.id ?? "");
    }
  }, [
    currentRole?.id,
    deadDemonPlayers,
    scarletDemonRoleId,
    scriptDemonRoles,
  ]);
  const previousPukkaTarget = useMemo(() => {
    if (currentRole?.id !== "pukka" || !selectedPlayer) return null;
    const previousMessage = [...nightMessages]
      .filter(
        (message) =>
          message.player_id === selectedPlayer.id &&
          message.role_id === "pukka" &&
          message.round < state.round,
      )
      .sort((left, right) => {
        if (left.round !== right.round) return right.round - left.round;
        return (
          new Date(right.created_at).getTime() -
          new Date(left.created_at).getTime()
        );
      })
      .find((message) => Boolean(getRoleSkillMessage(message.body)));
    const previousBody = previousMessage
      ? getRoleSkillMessage(previousMessage.body)
      : null;
    const previousSeat = previousBody
      ? extractSeatNumbers(previousBody)[0]
      : undefined;
    return previousSeat === undefined
      ? null
      : state.players.find((player) => player.seat === previousSeat) ?? null;
  }, [currentRole?.id, nightMessages, selectedPlayer, state.players, state.round]);
  const nodashiiPoisonedPlayers = useMemo(() => {
    if (currentRole?.id !== "nodashii" || !selectedPlayer) return [];
    return getNearestPlayersByTeam(
      state.players,
      selectedPlayer.id,
      "镇民",
      getRole,
      registerSpyAsTownsfolkForAdjacency,
    );
  }, [
    currentRole?.id,
    registerSpyAsTownsfolkForAdjacency,
    selectedPlayer,
    state.players,
  ]);
  const persistNodashiiPoisonTargets = () => {
    if (currentRole?.id !== "nodashii" || !selectedPlayer) return;
    const noteId = `${nodashiiPoisonNotePrefix}${selectedPlayer.id}`;
    const targetIds = new Set(
      nodashiiPoisonedPlayers.map((player) => player.id),
    );
    const now = new Date().toISOString();
    onUpdate({
      players: state.players.map((player) => {
        const notes = parsePlayerNotes(player.notes);
        const existing = notes.find((note) => note.id === noteId);
        const remaining = notes.filter((note) => note.id !== noteId);
        return {
          ...player,
          notes: serializePlayerNotes(
            targetIds.has(player.id)
              ? [
                  {
                    id: noteId,
                    body: "诺-达鲷持续中毒",
                    createdAt: existing?.createdAt ?? now,
                  },
                  ...remaining,
                ]
              : remaining,
          ),
        };
      }),
    });
  };
  const vigormortisPoisonCandidates = useMemo(() => {
    if (currentRole?.id !== "vigormortis" || !singleSkillTargetId) return [];
    const target = state.players.find(
      (player) => player.id === singleSkillTargetId,
    );
    if (!target || getRole(target.roleId).team !== "爪牙") return [];
    return getNearestPlayersByTeam(
      state.players,
      target.id,
      "镇民",
      getRole,
      registerSpyAsTownsfolkForAdjacency,
    );
  }, [
    currentRole?.id,
    registerSpyAsTownsfolkForAdjacency,
    singleSkillTargetId,
    state.players,
  ]);
  const latestPlayerSkillChoiceEntry = useMemo(() => {
    if (!targetPlayerId || !currentRole) return null;
    const choiceRound =
      getTroubleBrewingSkill(currentRole.id)?.playerChoice?.phase === "day" &&
      state.phase === "夜晚"
        ? Math.max(1, state.round - 1)
        : state.round;
    return playerMessages
      .filter(
        (message) =>
          message.player_id === targetPlayerId &&
          message.round === choiceRound,
      )
      .map((message) => ({
        message,
        choice: parsePlayerSkillChoiceMessage(message.body),
      }))
      .filter(
        (
          entry,
        ): entry is {
          message: PlayerMessage;
          choice: NonNullable<
            ReturnType<typeof parsePlayerSkillChoiceMessage>
          >;
        } => entry.choice?.roleId === currentRole.id,
      )
      .sort(
        (left, right) =>
          new Date(right.message.created_at).getTime() -
          new Date(left.message.created_at).getTime(),
      )[0] ?? null;
  }, [currentRole, playerMessages, state.phase, state.round, targetPlayerId]);
  const latestPlayerSkillChoice = latestPlayerSkillChoiceEntry?.choice ?? null;
  const latestPlayerSkillChoiceMessageId =
    latestPlayerSkillChoiceEntry?.message.id ?? "";
  const previousDayRound = Math.max(1, state.round - 1);
  const townCrierNominators = useMemo(
    () =>
      nominations
        .filter((nomination) => nomination.round === previousDayRound)
        .map((nomination) =>
          state.players.find(
            (player) => player.id === nomination.nominator_player_id,
          ),
        )
        .filter((player): player is Player => Boolean(player)),
    [nominations, previousDayRound, state.players],
  );
  const townCrierActualYes = townCrierNominators.some(
    (player) => getRole(player.roleId).team === "爪牙",
  );
  const townCrierResultOptions = useMemo(() => {
    const options = new Set([townCrierActualYes]);
    if (townCrierNominators.some((player) => player.roleId === "recluse")) {
      options.add(true);
    }
    if (
      townCrierNominators.some(
        (player) => player.roleId === "spy" || player.roleId === "marionette",
      )
    ) {
      options.add(false);
    }
    return options;
  }, [townCrierActualYes, townCrierNominators]);
  const barberDemon = useMemo(
    () =>
      state.players.find(
        (player) => player.alive && getRole(player.roleId).team === "恶魔",
      ) ?? null,
    [state.players],
  );
  const barberSwapCandidates = useMemo(
    () =>
      state.players.filter(
        (player) =>
          getRole(player.roleId).team !== "恶魔" ||
          player.id === barberDemon?.id,
      ),
    [barberDemon?.id, state.players],
  );
  const jugglerGuessRows = useMemo(() => {
    if (currentRole?.id !== "juggler") return [];
    return (latestPlayerSkillChoice?.guesses ?? []).map((guess) => {
      const target = state.players.find(
        (player) => player.id === guess.playerId,
      );
      const guessedRole = getRole(guess.roleId);
      const actualRole = getRole(target?.roleId ?? "");
      const correct = Boolean(target && target.roleId === guess.roleId);
      const registrationCompatible = Boolean(
        target && canRegisterAsRole(target.roleId, guess.roleId, getRole),
      );
      const flexible = Boolean(
        target && ["recluse", "spy"].includes(target.roleId),
      );
      return {
        target,
        guessedRole,
        actualRole,
        correct,
        registrationCompatible,
        flexible,
      };
    });
  }, [currentRole?.id, latestPlayerSkillChoice?.guesses, state.players]);
  const hasJugglerSubmission = Boolean(
    currentRole?.id === "juggler" &&
      latestPlayerSkillChoice?.guesses !== undefined,
  );
  const calculatedJugglerResult = jugglerGuessRows.filter(
    (guess) => guess.correct,
  ).length;
  const jugglerResultOptions = useMemo(() => {
    let counts = new Set([0]);
    jugglerGuessRows.forEach((guess) => {
      const options = guess.registrationCompatible
        ? guess.flexible
          ? [0, 1]
          : [1]
        : [0];
      counts = new Set(
        [...counts].flatMap((count) =>
          options.map((matched) => count + matched),
        ),
      );
    });
    return [...counts].sort((left, right) => left - right);
  }, [jugglerGuessRows]);
  const ravenkeeperDeathNotified = nightMessages.some(
    (message) =>
      message.player_id === targetPlayerId &&
      message.round === state.round &&
      message.body === ravenkeeperDeathNotice,
  );
  const godfatherRevengeNotified = nightMessages.some(
    (message) =>
      message.player_id === targetPlayerId &&
      message.round === state.round &&
      message.body === triggeredAbilityNotices.godfather,
  );
  const pairSkillRole =
    currentRole?.id === "washerwoman" ||
    currentRole?.id === "librarian" ||
    currentRole?.id === "investigator" ||
    currentRole?.id === "fortune-teller" ||
    currentRole?.id === "chambermaid" ||
    currentRole?.id === "seamstress";
  const pairSkillCandidates =
    currentRole?.id === "chambermaid" || currentRole?.id === "seamstress"
      ? singleTargetCandidates
      : fortuneTellerCandidates;
  const pairSkillCandidateIds = pairSkillCandidates
    .map((player) => player.id)
    .join("|");
  const acceptsSubmittedPair =
    currentRole?.id === "fortune-teller" ||
    currentRole?.id === "chambermaid" ||
    currentRole?.id === "seamstress";
  const submittedPairFirst = acceptsSubmittedPair
    ? latestPlayerSkillChoice?.playerIds[0] ?? ""
    : "";
  const submittedPairSecond = acceptsSubmittedPair
    ? latestPlayerSkillChoice?.playerIds[1] ?? ""
    : "";

  useEffect(() => {
    if (!pairSkillRole) return;
    const candidateIds = pairSkillCandidateIds
      ? pairSkillCandidateIds.split("|")
      : [];
    const candidateIdSet = new Set(candidateIds);
    const nextFirst = submittedPairFirst && candidateIdSet.has(submittedPairFirst)
      ? submittedPairFirst
      : candidateIds[0] ?? "";
    const nextSecond =
      submittedPairSecond &&
      candidateIdSet.has(submittedPairSecond) &&
      submittedPairSecond !== nextFirst
        ? submittedPairSecond
        : candidateIds.find((playerId) => playerId !== nextFirst) ?? "";
    setSkillTargets({ first: nextFirst, second: nextSecond });
  }, [
    currentRole?.id,
    latestPlayerSkillChoiceMessageId,
    pairSkillCandidateIds,
    pairSkillRole,
    submittedPairFirst,
    submittedPairSecond,
    targetPlayerId,
  ]);
  useEffect(() => {
    if (!pairSkillRole) return;
    const candidateIds = new Set(pairSkillCandidates.map((player) => player.id));
    const first = candidateIds.has(skillTargets.first)
      ? skillTargets.first
      : pairSkillCandidates[0]?.id ?? "";
    const second =
      candidateIds.has(skillTargets.second) && skillTargets.second !== first
        ? skillTargets.second
        : pairSkillCandidates.find((player) => player.id !== first)?.id ?? "";
    if (first !== skillTargets.first || second !== skillTargets.second) {
      setSkillTargets({ first, second });
    }
  }, [
    pairSkillCandidateIds,
    pairSkillCandidates,
    pairSkillRole,
    skillTargets.first,
    skillTargets.second,
  ]);
  useEffect(() => {
    if (currentRole?.id !== "barber") return;
    const candidateIds = new Set(barberSwapCandidates.map((player) => player.id));
    const first = candidateIds.has(skillTargets.first)
      ? skillTargets.first
      : barberSwapCandidates[0]?.id ?? "";
    const second =
      candidateIds.has(skillTargets.second) && skillTargets.second !== first
        ? skillTargets.second
        : barberSwapCandidates.find((player) => player.id !== first)?.id ?? "";
    if (first !== skillTargets.first || second !== skillTargets.second) {
      setSkillTargets({ first, second });
    }
  }, [
    barberSwapCandidates,
    currentRole?.id,
    skillTargets.first,
    skillTargets.second,
  ]);

  const singleTargetCandidateIds = singleTargetCandidates
    .map((player) => player.id)
    .join("|");
  const submittedSingleTargetId =
    latestPlayerSkillChoice?.playerIds[0] ?? "";
  useEffect(() => {
    const candidateIds = singleTargetCandidateIds
      ? singleTargetCandidateIds.split("|")
      : [];
    const candidateIdSet = new Set(candidateIds);
    setSingleSkillTargetId(
      submittedSingleTargetId && candidateIdSet.has(submittedSingleTargetId)
        ? submittedSingleTargetId
        : candidateIds[0] ?? "",
    );
  }, [
    currentRole?.id,
    latestPlayerSkillChoiceMessageId,
    singleTargetCandidateIds,
    submittedSingleTargetId,
    targetPlayerId,
  ]);
  useEffect(() => {
    const candidateIds = new Set(singleTargetCandidates.map((player) => player.id));
    const nextTarget = candidateIds.has(singleSkillTargetId)
      ? singleSkillTargetId
      : singleTargetCandidates[0]?.id ?? "";
    if (nextTarget !== singleSkillTargetId) setSingleSkillTargetId(nextTarget);
  }, [
    singleSkillTargetId,
    singleTargetCandidateIds,
    singleTargetCandidates,
  ]);

  useEffect(() => {
    const needsSuccessor =
      currentRole?.id === "imp" &&
      Boolean(selectedPlayer) &&
      singleSkillTargetId === selectedPlayer?.id;
    if (!needsSuccessor) {
      if (impSuccessorPlayerId) setImpSuccessorPlayerId("");
      return;
    }
    const candidateIds = new Set(
      impSuccessorCandidates.map((player) => player.id),
    );
    const preferredSuccessor = latestPlayerSkillChoice?.playerIds[1];
    const nextSuccessor = preferredSuccessor && candidateIds.has(preferredSuccessor)
      ? preferredSuccessor
      : candidateIds.has(impSuccessorPlayerId)
        ? impSuccessorPlayerId
        : impSuccessorCandidates[0]?.id ?? "";
    if (nextSuccessor !== impSuccessorPlayerId) {
      setImpSuccessorPlayerId(nextSuccessor);
    }
  }, [
    currentRole?.id,
    impSuccessorCandidates,
    impSuccessorPlayerId,
    latestPlayerSkillChoice?.playerIds,
    selectedPlayer,
    singleSkillTargetId,
  ]);

  useEffect(() => {
    const target = state.players.find(
      (player) => player.id === singleSkillTargetId,
    );
    if (!target) return;
    if (currentRole?.id === "grandmother" && target.roleId === "spy") {
      const shownRoleIsGood = ["镇民", "外来者"].includes(
        getRole(revealedSkillRoleId).team,
      );
      if (!shownRoleIsGood) {
        setRevealedSkillRoleId(
          getScriptRoles(state.scriptId).find((role) =>
            ["镇民", "外来者"].includes(role.team),
          )?.id ?? "",
        );
      }
      return;
    }
    setRevealedSkillRoleId(target.roleId);
  }, [
    currentRole?.id,
    revealedSkillRoleId,
    singleSkillTargetId,
    state.players,
    state.scriptId,
  ]);

  useEffect(() => {
    if (currentRole?.id === "marionette") {
      const demon = state.players.find(
        (player) => getRole(player.roleId).team === "恶魔",
      );
      if (demon && singleSkillTargetId !== demon.id) {
        setSingleSkillTargetId(demon.id);
      }
      return;
    }
    if (currentRole?.id === "grandmother" && state.round <= 1) {
      const selectionIsValid = grandchildCandidates.some(
        (player) => player.id === singleSkillTargetId,
      );
      if (!selectionIsValid) {
        setSingleSkillTargetId(grandchildCandidates[0]?.id ?? "");
      }
    }
  }, [
    currentRole?.id,
    grandchildCandidates,
    singleSkillTargetId,
    state.players,
    state.round,
  ]);

  useEffect(() => {
    if (currentRole?.id !== "vigormortis") return;
    if (
      !vigormortisPoisonCandidates.some(
        (player) => player.id === skillTargets.second,
      )
    ) {
      setSkillTargets((current) => ({
        ...current,
        second: vigormortisPoisonCandidates[0]?.id ?? "",
      }));
    }
  }, [
    currentRole?.id,
    skillTargets.second,
    vigormortisPoisonCandidates,
  ]);

  useEffect(() => {
    setVigormortisKillConfirmed(false);
  }, [currentRole?.id, singleSkillTargetId, state.round]);

  useEffect(() => {
    setRegisterSpyAsTownsfolkForAdjacency(false);
  }, [currentRole?.id, state.round]);

  useEffect(() => {
    if (currentRole?.id !== "godfather" || state.round > 1) return;
    setGodfatherOutsiderRoleIds(actualOutsiderRoleIds);
  }, [actualOutsiderRoleIds, currentRole?.id, state.round]);

  const skillRoleOptions = useMemo(() => {
    const team =
      currentRole?.id === "washerwoman"
        ? "镇民"
        : currentRole?.id === "librarian"
          ? "外来者"
          : currentRole?.id === "investigator"
            ? "爪牙"
            : null;
    return team
      ? getScriptRoles(state.scriptId).filter((role) => role.team === team)
      : [];
  }, [currentRole?.id, state.scriptId]);

  useEffect(() => {
    if (!skillRoleOptions.some((role) => role.id === skillRoleId)) {
      setSkillRoleId(skillRoleOptions[0]?.id ?? "");
    }
  }, [skillRoleId, skillRoleOptions]);

  useEffect(() => {
    setLibrarianNoOutsider(false);
  }, [currentRole?.id]);

  const generateAutomaticPairSkill = useCallback(() => {
    const roleId = currentRole?.id;
    const targetTeam =
      roleId === "washerwoman"
        ? "镇民"
        : roleId === "librarian"
          ? "外来者"
          : roleId === "investigator"
            ? "爪牙"
            : null;
    if (!targetTeam) return;

    const matchingPlayers = state.players.filter(
      (player) => getRole(player.roleId).team === targetTeam,
    );
    if (
      (roleId === "librarian" || roleId === "investigator") &&
      matchingPlayers.length === 0
    ) {
      setLibrarianNoOutsider(true);
      setSkillTargets({ first: "", second: "" });
      return;
    }

    setLibrarianNoOutsider(false);
    const preferredTrueTargets = matchingPlayers.filter(
      (player) => player.id !== targetPlayerId,
    );
    const trueTargetPool = preferredTrueTargets.length
      ? preferredTrueTargets
      : matchingPlayers;
    const trueTarget =
      trueTargetPool[Math.floor(Math.random() * trueTargetPool.length)];
    if (!trueTarget) {
      const fallbackPlayers = state.players.filter(
        (player) => player.id !== targetPlayerId,
      );
      setSkillTargets({
        first: fallbackPlayers[0]?.id ?? state.players[0]?.id ?? "",
        second: fallbackPlayers[1]?.id ?? state.players[1]?.id ?? "",
      });
      setSkillRoleId(skillRoleOptions[0]?.id ?? "");
      return;
    }

    const preferredDistractors = state.players.filter(
      (player) =>
        player.id !== trueTarget.id && player.id !== targetPlayerId,
    );
    const allDistractors = preferredDistractors.length
      ? preferredDistractors
      : state.players.filter((player) => player.id !== trueTarget.id);
    const sameTeamDistractors = allDistractors.filter(
      (player) => getRole(player.roleId).team === targetTeam,
    );
    const otherTeamDistractors = allDistractors.filter(
      (player) => getRole(player.roleId).team !== targetTeam,
    );
    const distractorPool =
      sameTeamDistractors.length && otherTeamDistractors.length
        ? Math.random() < 0.5
          ? sameTeamDistractors
          : otherTeamDistractors
        : sameTeamDistractors.length
          ? sameTeamDistractors
          : otherTeamDistractors;
    const distractor =
      distractorPool[Math.floor(Math.random() * distractorPool.length)];
    const swapOrder = Math.random() >= 0.5;
    setSkillTargets({
      first: swapOrder && distractor ? distractor.id : trueTarget.id,
      second: swapOrder
        ? trueTarget.id
        : distractor?.id ?? "",
    });
    setSkillRoleId(trueTarget.roleId);
  }, [
    currentRole?.id,
    skillRoleOptions,
    state.players,
    targetPlayerId,
  ]);

  const automaticSkillKey = useMemo(() => {
    if (
      currentRole?.id !== "washerwoman" &&
      currentRole?.id !== "librarian" &&
      currentRole?.id !== "investigator"
    ) {
      return "";
    }
    return [
      currentRole.id,
      targetPlayerId,
      state.scriptId,
      state.players
        .map((player) => `${player.id}:${player.seat}:${player.roleId}`)
        .join("|"),
    ].join("::");
  }, [currentRole?.id, state.players, state.scriptId, targetPlayerId]);

  useEffect(() => {
    if (!automaticSkillKey) {
      lastAutomaticSkillKeyRef.current = "";
      return;
    }
    if (lastAutomaticSkillKeyRef.current === automaticSkillKey) return;
    lastAutomaticSkillKeyRef.current = automaticSkillKey;
    generateAutomaticPairSkill();
  }, [automaticSkillKey, generateAutomaticPairSkill]);

  useEffect(() => {
    if (currentRole?.id === "chef") {
      setChefResult(calculatedChefResult);
    }
  }, [calculatedChefResult, currentRole?.id]);

  const redHerringPlayerId =
    state.players.find(isFortuneTellerRedHerring)?.id ?? "";
  const updateRedHerring = (playerId: string) => {
    onUpdate({
      players: setFortuneTellerRedHerring(
        state.players,
        playerId,
        currentStageLabel,
      ),
    });
  };
  const getNightPlayerLabel = (playerId: string) => {
    const player = state.players.find((item) => item.id === playerId);
    if (!player) return "未知座位";
    const roomPlayer = roomPlayersById.get(player.id);
    const playerName = roomPlayer?.name || "未入座";
    return `${formatSeat(player.seat)} · ${playerName} · ${getRole(player.roleId).name}`;
  };
  const getNightPublicPlayerLabel = (playerId: string) => {
    const player = state.players.find((item) => item.id === playerId);
    if (!player) return "未知座位";
    const roomPlayer = roomPlayersById.get(player.id);
    return `${formatSeat(player.seat)} · ${roomPlayer?.name || "未入座"}`;
  };
  const getNightSeatLabel = (playerId: string) => {
    const player = state.players.find((item) => item.id === playerId);
    return player ? formatSeat(player.seat) : "未知座位";
  };
  const hasChambermaidAbilityActivity = (
    playerId: string,
    roleId: string,
    matchesRound: (round: number) => boolean,
  ) =>
    nightMessages.some(
      (message) =>
        message.player_id === playerId &&
        message.role_id === roleId &&
        matchesRound(message.round) &&
        (Boolean(getRoleSkillMessage(message.body)) ||
          (roleId === "godfather" &&
            message.body === triggeredAbilityNotices.godfather)),
    ) ||
    playerMessages.some((message) => {
      if (message.player_id !== playerId || !matchesRound(message.round)) {
        return false;
      }
      return parsePlayerSkillChoiceMessage(message.body)?.roleId === roleId;
    });
  const selectedAbilityIssueLabels = (() => {
    if (!selectedPlayer) return [];
    const issues: string[] = [];
    if (selectedPlayerHasNoShownAbility) {
      issues.push(
        `真实身份为${getRole(selectedPlayer.roleId).name}，展示能力不产生真实效果`,
      );
    }
    const statusKinds = new Set(
      (nightStatusByPlayerId.get(selectedPlayer.id) ?? []).map(
        (mark) => mark.kind,
      ),
    );
    if (statusKinds.has("poisoned")) issues.push("当前中毒");
    if (statusKinds.has("drunk")) issues.push("当前醉酒");
    return [...new Set(issues)];
  })();
  const vortoxInformationRoleIds = new Set([
    "washerwoman",
    "librarian",
    "investigator",
    "chef",
    "empath",
    "fortune-teller",
    "undertaker",
    "ravenkeeper",
    "grandmother",
    "chambermaid",
    "juggler",
    "oracle",
    "town-crier",
    "seamstress",
  ]);
  const confirmSkillResult = ({
    title,
    sendLines,
    sentMatchesBaseline,
    sentMatchesStrictBaseline,
    baseline,
    caveats = [],
  }: {
    title: string;
    sendLines: string[];
    sentMatchesBaseline: boolean;
    sentMatchesStrictBaseline?: boolean | null;
    baseline: string;
    caveats?: string[];
  }) => {
    const recipient = selectedPlayer
      ? `${formatSeat(selectedPlayer.seat)} · ${selectedPlayerName}`
      : selectedPlayerName;
    const vortoxRequiresFalseInformation = Boolean(
      vortoxActive &&
      currentRole &&
      vortoxInformationRoleIds.has(currentRole.id) &&
      selectedAbilityIssueLabels.length === 0,
    );
    const informationCompliance = getInformationResultCompliance({
      vortoxActive: vortoxRequiresFalseInformation,
      registrationCompatible: sentMatchesBaseline,
      matchesStrictTruth:
        sentMatchesStrictBaseline === undefined
          ? sentMatchesBaseline
          : sentMatchesStrictBaseline,
    });
    const resultMatchesRules = informationCompliance !== false;
    const judgement = selectedAbilityIssueLabels.length
      ? "辅助判断：结果可自由裁定（该角色能力当前可能失效）"
      : informationCompliance === null
        ? "辅助判断：涡流生效，请按本晚实际唤醒或登记结果确保信息为假"
      : resultMatchesRules
        ? vortoxRequiresFalseInformation
          ? "辅助判断：涡流生效，发送结果与真实基准不符，符合规则"
          : "辅助判断：符合当前真实身份基准"
        : vortoxRequiresFalseInformation
          ? "辅助判断：涡流生效，镇民不能获得真实信息"
          : "辅助判断：与当前真实身份基准不符";
    const issueLines = selectedAbilityIssueLabels.length
      ? [`能力状态：${selectedAbilityIssueLabels.join("、")}`]
      : [];
    const effectiveCaveats = [
      ...(vortoxRequiresFalseInformation
        ? ["存活且能力正常的涡流要求镇民信息必定为假"]
        : []),
      ...caveats,
    ];
    const caveatLines = effectiveCaveats.length
      ? ["规则例外：" + effectiveCaveats.join("；")]
      : [];
    return new Promise<boolean>((resolve) => {
      setSkillResultConfirmation({
        title,
        recipient,
        sendLines,
        judgement,
        baseline,
        issueLines,
        caveatLines,
        mismatch:
          selectedAbilityIssueLabels.length === 0 && !resultMatchesRules,
        resolve,
      });
    });
  };
  const closeSkillResultConfirmation = (confirmed: boolean) => {
    if (!skillResultConfirmation) return;
    const { resolve } = skillResultConfirmation;
    setSkillResultConfirmation(null);
    resolve(confirmed);
  };
  const conversation = useMemo(
    () =>
      [
        ...nightMessages
          .filter((message) => message.player_id === targetPlayerId)
          .map((message) => {
            const skillBody = getRoleSkillMessage(message.body);
            return {
              ...message,
              body: getNightMessageDisplayBody(message.body),
              direction: "outgoing" as const,
              label: `上帝 · ${getGameStageLabel("夜晚", message.round)} · ${getRole(message.role_id).name}${skillBody ? " · 技能" : ""}`,
              avatar: "上",
            };
          }),
        ...playerMessages
          .filter((message) => message.player_id === targetPlayerId)
          .map((message) => {
            const skillChoice = parsePlayerSkillChoiceMessage(message.body);
            return {
              ...message,
              body: getPlayerMessageDisplayBody(message.body),
              direction: "incoming" as const,
              label: `${selectedPlayerName} · 第 ${message.round} 回合${skillChoice ? " · 技能选择" : ""}`,
              avatar: selectedPlayer
                ? formatSeat(selectedPlayer.seat)
                : "未知",
            };
          }),
      ].sort(
        (left, right) =>
          new Date(left.created_at).getTime() -
          new Date(right.created_at).getTime(),
      ),
    [
      nightMessages,
      playerMessages,
      selectedPlayer,
      selectedPlayerName,
      targetPlayerId,
    ],
  );
  const latestMessageKey = conversation.length
    ? `${targetPlayerId}-${conversation[conversation.length - 1].direction}-${conversation[conversation.length - 1].id}`
    : targetPlayerId;

  useEffect(() => {
    const timelineElement = timelineRef.current;
    if (!timelineElement) return;
    const frame = requestAnimationFrame(() => {
      timelineElement.scrollTop = timelineElement.scrollHeight;
    });
    return () => cancelAnimationFrame(frame);
  }, [latestMessageKey]);

  useEffect(() => {
    if (
      targetPlayerId &&
      unreadPlayerMessages.some(
        (message) => message.player_id === targetPlayerId,
      )
    ) {
      onReadPlayerMessages(targetPlayerId);
    }
  }, [onReadPlayerMessages, targetPlayerId, unreadPlayerMessages]);

  const canSend =
    Boolean(room) &&
    Boolean(currentRole) &&
    Boolean(selectedRoomPlayer?.is_claimed) &&
    Boolean(messageBody.trim()) &&
    !sending;
  const currentSkillAlreadyResolved = Boolean(
    currentSkillDefinition?.playerChoice?.oneUse &&
      selectedPlayer &&
      nightMessages.some((message) => {
        if (
          message.player_id !== selectedPlayer.id ||
          message.role_id !== currentRole?.id
        ) return false;
        const skillBody = getRoleSkillMessage(message.body);
        return Boolean(skillBody && !skillBody.includes("等待夜晚结算"));
      }),
  );
  const currentRoundRamsaySkillResolved = Boolean(
    selectedPlayer &&
      ["town-crier", "gossip", "barber"].includes(currentRole?.id ?? "") &&
      nightMessages.some(
        (message) =>
          message.player_id === selectedPlayer.id &&
          message.role_id === currentRole?.id &&
          message.round === state.round &&
          Boolean(getRoleSkillMessage(message.body)),
      ),
  );
  const canUseSkill =
    Boolean(room) &&
    state.phase === "夜晚" &&
    Boolean(currentRole) &&
    Boolean(currentAction?.canAct) &&
    Boolean(selectedRoomPlayer?.is_claimed || currentRole?.id === "barber") &&
    !currentSkillAlreadyResolved &&
    !currentRoundRamsaySkillResolved &&
    !sending;
  const canResolveBarber =
    currentRole?.id === "barber" &&
    state.phase === "夜晚" &&
    Boolean(currentAction?.canAct) &&
    !currentRoundRamsaySkillResolved &&
    !sending;
  const canUseSingleTargetSkill =
    canUseSkill && !firstNightTargetSkillLocked;
  const canResolveRoleReveal =
    currentRole?.id !== "ravenkeeper" || Boolean(latestPlayerSkillChoice);

  const sendDemonBluffs = async () => {
    if (
      !currentRole ||
      !demonBluffsAvailable ||
      demonBluffRoleIds.length !== 3 ||
      demonInfoAlreadySent ||
      !selectedPlayer ||
      !selectedRoomPlayer?.is_claimed ||
      !canUseSkill
    ) {
      return;
    }
    setSendingBluffs(true);
    setSendError("");
    try {
      if (!demonBluffsAlreadySent) {
        await onSendMessage({
          playerId: selectedPlayer.id,
          roleId: currentRole.id,
          body: buildDemonBluffMessage(demonBluffRoleIds),
        });
      }
      if (!demonMinionInfoAlreadySent) {
        await onSendMessage({
          playerId: selectedPlayer.id,
          roleId: currentRole.id,
          body: demonMinionInfoBody,
        });
      }
    } catch {
      setSendError(
        selectedRoomPlayer?.is_claimed
          ? "恶魔首夜信息发送失败，请稍后重试"
          : "恶魔尚未入座，暂时无法接收身份",
      );
    } finally {
      setSendingBluffs(false);
    }
  };

  const sendMinionInfo = async () => {
    if (!currentRole || !selectedPlayer || !isMinionInfoAction || !room || sending) {
      return;
    }
    const recipients = firstNightAwakeMinionPlayers.filter(
      (player) => roomPlayersById.get(player.id)?.is_claimed,
    );
    if (!recipients.length) {
      setSendError("爪牙玩家入座后才可发送阵营信息");
      return;
    }
    for (const recipient of recipients) {
      const body = [
        `恶魔身份：${demonIdentitySummary}`,
        `爪牙同伴身份：${
          firstNightAwakeMinionPlayers
            .filter((player) => player.id !== recipient.id)
            .map(formatSeatRoleIdentity)
            .join("、") || "无"
        }`,
      ].join("；");
      const sent = await submitSkillToPlayer(
        recipient.id,
        recipient.roleId,
        body,
        false,
      );
      if (!sent) return;
    }
  };

  const submitMessage = async () => {
    const body = messageBody.trim();
    if (!currentRole || !selectedPlayer || !body || !canSend) return;
    setSendingMode("message");
    setSendError("");
    try {
      await onSendMessage({
        playerId: selectedPlayer.id,
        roleId: currentRole.id,
        body,
      });
      setMessageBody("");
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : "";
      setSendError(
        /claimed player/i.test(message)
          ? "该玩家尚未入座，暂时无法接收信息"
          : /function|night_messages|schema cache/i.test(message)
            ? "夜间消息数据库尚未配置"
            : "发送失败，请稍后重试",
      );
    } finally {
      setSendingMode(null);
    }
  };

  const submitSkill = async (body: string) => {
    if (!currentRole || !selectedPlayer || !body.trim() || !canUseSkill) {
      return false;
    }
    setSendingMode("skill");
    setSendError("");
    try {
      await onSendMessage({
        playerId: selectedPlayer.id,
        roleId: currentRole.id,
        body: buildRoleSkillMessage(body),
      });
      return true;
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : "";
      setSendError(
        /claimed player/i.test(message)
          ? "该玩家尚未入座，暂时无法接收信息"
          : /function|night_messages|schema cache/i.test(message)
            ? "夜间消息数据库尚未配置"
            : "技能信息发送失败，请稍后重试",
      );
      return false;
    } finally {
      setSendingMode(null);
    }
  };

  const confirmPhilosopherAbility = async () => {
    if (!selectedPlayer || selectedPlayer.roleId !== "philosopher") return;
    const roleId = latestPlayerSkillChoice?.roleIdChoice ?? "";
    const chosenRole = getScriptRoles(state.scriptId).find(
      (role) => role.id === roleId,
    );
    if (
      !chosenRole ||
      (chosenRole.team !== "镇民" && chosenRole.team !== "外来者")
    ) {
      setSendError("请选择当前剧本中的善良角色");
      return;
    }
    const hasAbilityEffect = selectedAbilityIssueLabels.length === 0;
    const sent = await submitSkill(
      hasAbilityEffect
        ? buildPhilosopherAbilityMessage(chosenRole.name)
        : buildPhilosopherFailedAbilityMessage(chosenRole.name),
    );
    if (!sent) return;
    const players = setPhilosopherAbility({
      players: state.players,
      philosopherPlayerId: selectedPlayer.id,
      roleId: chosenRole.id,
      roleName: chosenRole.name,
      stage: currentStageLabel,
      hasAbilityEffect,
    });
    const nextActions = getNightActions(
      players,
      state.phase === "夜晚" && state.round <= 1,
      state.scriptId,
      state.round,
      nightActionContext,
    );
    const acquiredAbilityIndex = nextActions.findIndex(
      (action) =>
        action.isPhilosopherAbility && action.playerId === selectedPlayer.id,
    );
    onUpdate({
      players,
      nightIndex:
        acquiredAbilityIndex >= 0 ? acquiredAbilityIndex : state.nightIndex,
    });
  };

  const submitSkillToPlayer = async (
    playerId: string,
    roleId: string,
    body: string,
    asSkill = true,
  ) => {
    if (!body.trim() || sending) return false;
    setSendingMode("skill");
    setSendError("");
    try {
      await onSendMessage({
        playerId,
        roleId,
        body: asSkill ? buildRoleSkillMessage(body) : body,
      });
      return true;
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : "";
      setSendError(
        /claimed player/i.test(message)
          ? "目标玩家尚未入座，暂时无法接收信息"
          : "技能信息发送失败，请稍后重试",
      );
      return false;
    } finally {
      setSendingMode(null);
    }
  };

  const pairTargetsReady =
    Boolean(skillTargets.first) &&
    Boolean(skillTargets.second) &&
    skillTargets.first !== skillTargets.second;
  const noPairRoleInPlay = Boolean(
    librarianNoOutsider &&
      (currentRole?.id === "librarian" || currentRole?.id === "investigator"),
  );
  const sendPairRoleSkill = async () => {
    if (
      !currentRole ||
      (noPairRoleInPlay
        ? false
        : !pairTargetsReady || !skillRoleId)
    ) {
      return;
    }
    const first = getNightPublicPlayerLabel(skillTargets.first);
    const second = getNightPublicPlayerLabel(skillTargets.second);
    const selectedInfoRole = getRole(skillRoleId);
    const body =
      currentRole.id === "washerwoman"
        ? `${first} 和 ${second} 中，有一人是${selectedInfoRole.name}`
        : currentRole.id === "librarian" || currentRole.id === "investigator"
          ? noPairRoleInPlay
            ? `本局没有${currentRole.id === "librarian" ? "外来者" : "爪牙"}`
            : `${first} 和 ${second} 中，有一人是${selectedInfoRole.name}`
          : `${first} 和 ${second} 中，有一人是${selectedInfoRole.name}`;
    const targetPlayers = [skillTargets.first, skillTargets.second]
      .map((playerId) => state.players.find((player) => player.id === playerId))
      .filter((player): player is Player => Boolean(player));
    const actualOutsiders = state.players.filter(
      (player) => getRole(player.roleId).team === "外来者",
    );
    const actualMinions = state.players.filter(
      (player) => getRole(player.roleId).team === "爪牙",
    );
    const sentMatchesBaseline =
      noPairRoleInPlay
        ? currentRole.id === "librarian"
          ? actualOutsiders.every((player) => player.roleId === "recluse")
          : actualMinions.every((player) => player.roleId === "spy")
        : targetPlayers.some((player) =>
            canRegisterAsRole(player.roleId, skillRoleId, getRole),
          );
    const sentMatchesStrictBaseline = noPairRoleInPlay
      ? currentRole.id === "librarian"
        ? actualOutsiders.length === 0
        : actualMinions.length === 0
      : targetPlayers.some((player) => player.roleId === skillRoleId);
    const baseline =
      noPairRoleInPlay
        ? currentRole.id === "librarian"
          ? actualOutsiders.length
            ? `场上实际有外来者：${actualOutsiders.map((player) => `${formatSeat(player.seat)} ${getRole(player.roleId).name}`).join("、")}`
            : "场上确实没有外来者"
          : actualMinions.length
            ? `场上实际有爪牙：${actualMinions.map((player) => `${formatSeat(player.seat)} ${getRole(player.roleId).name}`).join("、")}`
            : "场上确实没有爪牙"
        : `两名目标的真实身份为${targetPlayers.map((player) => `${formatSeat(player.seat)} ${getRole(player.roleId).name}`).join("、") || "未知"}`;
    const hasRelevantRegistrationRole =
      currentRole.id === "investigator"
        ? noPairRoleInPlay
          ? actualMinions.some((player) => player.roleId === "spy")
          : targetPlayers.some((player) => player.roleId === "recluse")
        : targetPlayers.some((player) => player.roleId === "spy") ||
          (currentRole.id === "librarian" &&
            librarianNoOutsider &&
            actualOutsiders.some((player) => player.roleId === "recluse"));
    const caveats = hasRelevantRegistrationRole
      ? [
          currentRole.id === "investigator"
            ? noPairRoleInPlay
              ? "间谍可能被登记为善良；说书人可据此发送“没有爪牙”"
              : "陌客可能被登记为爪牙或特定爪牙角色"
            : currentRole.id === "librarian" && librarianNoOutsider
              ? "陌客可能被登记为非外来者，最终信息可由上帝裁定"
              : "间谍可能被登记为镇民或外来者及相应角色",
        ]
      : [];
    if (
      !(await confirmSkillResult({
        title: `确认发送${currentRole.name}信息？`,
        sendLines: [`发送内容：${body}`],
        sentMatchesBaseline,
        sentMatchesStrictBaseline,
        baseline,
        caveats,
      }))
    ) return;
    void submitSkill(body);
  };

  const sendChefResult = async () => {
    const registrationRoles = state.players.filter((player) =>
      ["recluse", "spy"].includes(player.roleId),
    );
    if (!(await confirmSkillResult({
      title: "确认发送厨师结果？",
      sendLines: [`发送结果：${chefResult} 对`],
      sentMatchesBaseline: chefResultOptions.includes(chefResult),
      sentMatchesStrictBaseline: chefResult === calculatedChefResult,
      baseline: `按登记规则可为 ${chefResultOptions.join("、")} 对（按真实阵营为 ${calculatedChefResult} 对）`,
      caveats: registrationRoles.length
        ? [`${registrationRoles.map((player) => `${formatSeat(player.seat)} ${getRole(player.roleId).name}`).join("、")}可能改变登记结果`]
        : [],
    }))) return;
    void submitSkill(`相邻邪恶玩家共有 ${chefResult} 对`);
  };

  const sendEmpathResult = async (count: number) => {
    const registrationRoles = empathNeighbors.filter((player) =>
      ["recluse", "spy"].includes(player.roleId),
    );
    if (!(await confirmSkillResult({
      title: "确认发送共情者结果？",
      sendLines: [`发送结果：${count} 名邪恶玩家`],
      sentMatchesBaseline: empathResultOptions.includes(count),
      sentMatchesStrictBaseline: count === calculatedEmpathResult,
      baseline: `两名存活邻座为${empathNeighbors.map((player) => `${formatSeat(player.seat)} ${getRole(player.roleId).name}`).join("、") || "未找到"}；按登记规则可为 ${empathResultOptions.join("、")}（按真实阵营为 ${calculatedEmpathResult}）`,
      caveats: registrationRoles.length
        ? [`${registrationRoles.map((player) => getRole(player.roleId).name).join("、")}可能改变善恶登记`]
        : [],
    }))) return;
    void submitSkill(`本晚两名存活邻座中有 ${count} 名邪恶玩家`);
  };

  const sendSingleTargetSkill = async () => {
    if (!currentRole || !singleSkillTargetId) return;
    if (state.phase !== "夜晚") {
      setSendError("请先进入夜晚阶段再结算夜间能力");
      return;
    }
    if (firstNightTargetSkillLocked) {
      setSendError(`${currentRole.name}首夜不能发动这项能力`);
      return;
    }
    if (
      currentRole.id === "godfather" &&
      (!godfatherRevengeNotified || !latestPlayerSkillChoice)
    ) {
      return;
    }
    if (
      currentRole.id === "devils-advocate" &&
      singleSkillTargetId === previousDevilsAdvocateTargetId
    ) {
      setSendError("魔鬼代言人不能连续两晚选择同一名玩家");
      return;
    }
    const targetLabel = getNightSeatLabel(singleSkillTargetId);
    const targetIsSelf = singleSkillTargetId === selectedPlayer?.id;
    const impSuccessor =
      currentRole.id === "imp" && targetIsSelf
        ? impSuccessorCandidates.find(
            (player) => player.id === impSuccessorPlayerId,
          )
        : undefined;
    if (
      currentRole.id === "imp" &&
      targetIsSelf &&
      !window.confirm(
        impSuccessor
          ? `确认小恶魔自杀，并将小恶魔身份传给${getNightSeatLabel(impSuccessor.id)}？`
          : "确认小恶魔自杀？当前没有存活爪牙可以继承，小恶魔死亡后游戏可能结束。",
      )
    ) {
      return;
    }
    const vigormortisTarget = state.players.find(
      (player) => player.id === singleSkillTargetId,
    );
    const vigormortisKillsMinion = Boolean(
      currentRole.id === "vigormortis" &&
      selectedAbilityIssueLabels.length === 0 &&
      vigormortisKillConfirmed &&
      vigormortisTarget &&
      getRole(vigormortisTarget.roleId).team === "爪牙",
    );
    if (vigormortisKillsMinion && !skillTargets.second) {
      setSendError("请选择一名邻近镇民中毒");
      return;
    }
    const adjacencyRegistrationNote = registerSpyAsTownsfolkForAdjacency
      ? "（本次将间谍登记为镇民）"
      : "（本次按真实身份判定）";
    const body =
      currentRole.id === "monk"
        ? "本晚保护目标：" + targetLabel
        : currentRole.id === "butler"
          ? "本晚主人：" + targetLabel
          : currentRole.id === "poisoner"
            ? "本晚中毒目标：" + targetLabel
            : currentRole.id === "devils-advocate"
              ? "本晚免死目标：" + targetLabel
            : currentRole.id === "imp"
              ? "本晚攻击目标：" +
                targetLabel +
                (impSuccessor
                  ? `（自杀，恶魔传给${getNightSeatLabel(impSuccessor.id)}）`
                  : targetIsSelf
                    ? "（自杀，无存活爪牙继承）"
                    : "")
              : currentRole.id === "pukka"
                ? "本晚新中毒目标（先放置）：" +
                  targetLabel +
                  (previousPukkaTarget
                    ? `；随后上一名中毒者${formatSeat(previousPukkaTarget.seat)}结算死亡并恢复健康${previousPukkaTarget.id === singleSkillTargetId ? "（与新目标相同，最终恢复健康）" : ""}`
                    : state.round <= 1
                      ? "；首夜没有上一名中毒者"
                      : "；未找到上一名中毒记录，请上帝手动核对")
                : currentRole.id === "vigormortis"
                  ? "本晚攻击目标：" + targetLabel +
                    (vigormortisKillsMinion
                      ? `；目标爪牙实际死亡并保留能力，${getNightSeatLabel(skillTargets.second)}中毒${adjacencyRegistrationNote}`
                      : getRole(vigormortisTarget?.roleId ?? "").team === "爪牙"
                        ? "；目标为爪牙，但尚未确认实际死亡，不授予保留能力"
                      : "")
                  : currentRole.id === "nodashii"
                    ? "本晚攻击目标：" + targetLabel
                    : currentRole.id === "vortox"
                      ? "本晚攻击目标：" + targetLabel
                    : currentRole.id === "godfather"
                      ? "本晚复仇目标：" + targetLabel
              : currentRole.id === "slayer"
                ? "本局射击目标：" + targetLabel
                : "本轮选择目标：" + targetLabel;
    const sent = await submitSkill(body);
    if (sent && selectedPlayer?.roleId === "lunatic") {
      const trueDemons = state.players.filter(
        (player) =>
          player.id !== selectedPlayer.id &&
          getRole(player.roleId).team === "恶魔",
      );
      for (const demon of trueDemons) {
        try {
          await onSendMessage({
            playerId: demon.id,
            roleId: demon.roleId,
            body: `疯子${formatSeat(selectedPlayer.seat)}本晚选择：${targetLabel}`,
          });
        } catch {
          setSendError(`疯子的选择已记录，但未能转告${formatSeat(demon.seat)}恶魔`);
        }
      }
    }
    if (
      sent &&
      currentRole.id === "pukka" &&
      selectedAbilityIssueLabels.length === 0 &&
      previousPukkaTarget?.alive
    ) {
      const died = await onSetPlayerAlive(previousPukkaTarget.id, false);
      if (!died) {
        setSendError("上一名中毒者受到死亡保护，本晚没有死亡");
      }
    }
    if (sent && currentRole.id === "nodashii") {
      persistNodashiiPoisonTargets();
    }
    if (sent && vigormortisKillsMinion && vigormortisTarget) {
      const retainedNote: PlayerNoteEntry = {
        id: `${vigormortisRetainedAbilityNoteId}:${selectedPlayer?.id ?? "unknown"}`,
        body: "被亡骨魔杀死：死亡后保留爪牙能力",
        createdAt: new Date().toISOString(),
        stage: currentStageLabel,
      };
      onUpdate({
        players: state.players.map((player) =>
          player.id === vigormortisTarget.id
            ? {
                ...player,
                alive: false,
                notes: serializePlayerNotes([
                  retainedNote,
                  ...parsePlayerNotes(player.notes).filter(
                    (note) =>
                      !note.id.startsWith(vigormortisRetainedAbilityNoteId),
                  ),
                ]),
              }
            : player,
        ),
      });
      setVigormortisKillConfirmed(false);
    }
    if (
      !sent ||
      selectedPlayerHasNoShownAbility ||
      currentRole.id !== "imp" ||
      !targetIsSelf
    ) {
      return;
    }
    onUpdate({
      players: state.players.map((player) => {
        if (player.id === selectedPlayer?.id) return { ...player, alive: false };
        if (impSuccessor && player.id === impSuccessor.id) {
          return {
            ...player,
            roleId: "imp",
            drunkRoleId: "",
            identityMessage: "你已继承小恶魔身份。",
          };
        }
        return player;
      }),
    });
  };

  const sendNodashiiPoisonSetup = async () => {
    if (!isNodashiiFirstNight || !currentRole || !selectedPlayer) return;
    const poisonedSeats = nodashiiPoisonedPlayers.map((player) =>
      formatSeat(player.seat),
    );
    if (
      !window.confirm(
        `确认把${poisonedSeats.join("、") || "未找到镇民"}标记为诺-达鲷持续中毒？\n\n这只写入主持人魔典，不会通知诺-达鲷玩家。`,
      )
    ) return;
    persistNodashiiPoisonTargets();
    setSendError("");
  };

  const sendGodfatherOutsiderInfo = async () => {
    if (currentRole?.id !== "godfather") return;
    const selectedRoleIds = [...godfatherOutsiderRoleIds].sort();
    const actualRoleIds = [...actualOutsiderRoleIds].sort();
    const omittedActualRoles = actualRoleIds.filter(
      (roleId) => !selectedRoleIds.includes(roleId),
    );
    const registeredExtras = selectedRoleIds.filter(
      (roleId) => !actualRoleIds.includes(roleId),
    );
    const spyCount = state.players.filter((player) => player.roleId === "spy").length;
    const matchesRegistrationRules =
      omittedActualRoles.length === 0 && registeredExtras.length <= spyCount;
    const selectedNames = selectedRoleIds.map((roleId) => getRole(roleId).name);
    const actualNames = actualRoleIds.map((roleId) => getRole(roleId).name);
    if (!(await confirmSkillResult({
      title: "确认发送教父首夜信息？",
      sendLines: [
        selectedNames.length
          ? `发送在场外来者：${selectedNames.join("、")}`
          : "发送：本局没有在场外来者",
      ],
      sentMatchesBaseline: matchesRegistrationRules,
      baseline: actualNames.length
        ? `真实在场外来者：${actualNames.join("、")}`
        : "真实在场外来者：无",
      caveats: spyCount
        ? [`场上有 ${spyCount} 名间谍，可各自额外登记为一个外来者角色`]
        : [],
    }))) return;
    void submitSkill(
      selectedNames.length
        ? `本局在场外来者：${selectedNames.join("、")}`
        : "本局没有在场外来者",
    );
  };

  const sendNightwatchmanNotice = async () => {
    if (!selectedPlayer || !singleSkillTargetId) return;
    if (selectedAbilityIssueLabels.length) {
      await submitSkill(
        `你选择了${getNightSeatLabel(singleSkillTargetId)}，但本晚能力未生效`,
      );
      return;
    }
    const target = state.players.find(
      (player) => player.id === singleSkillTargetId,
    );
    if (!target) return;
    const targetLabel = formatSeat(target.seat);
    const sourceLabel = formatSeat(selectedPlayer.seat);
    if (selectedPlayerHasNoShownAbility) {
      await submitSkillToPlayer(
        selectedPlayer.id,
        "nightwatchman",
        `你选择了${targetLabel}接收守夜人通知`,
      );
      return;
    }
    const sent = await submitSkillToPlayer(
      target.id,
      getPlayerVisibleRoleId(target.roleId, target.drunkRoleId),
      `${sourceLabel}是守夜人`,
      false,
    );
    if (sent) {
      await submitSkillToPlayer(
        selectedPlayer.id,
        "nightwatchman",
        `已向${targetLabel}确认你的守夜人身份`,
      );
    }
  };

  const sendMarionetteNotice = () => {
    if (!selectedPlayer || !singleSkillTargetId) return;
    void submitSkillToPlayer(
      singleSkillTargetId,
      state.players.find((player) => player.id === singleSkillTargetId)
        ?.roleId ?? "imp",
      `${formatSeat(selectedPlayer.seat)}是提线木偶`,
      false,
    );
  };

  const sendRoleRevealSkill = async () => {
    if (
      !currentRole ||
      !singleSkillTargetId ||
      !revealedSkillRoleId ||
      !canResolveRoleReveal
    ) return;
    const targetLabel = getNightSeatLabel(singleSkillTargetId);
    const shownRole = getRole(revealedSkillRoleId);
    const body = currentRole.id === "undertaker"
      ? "今天被处决的" + targetLabel + "是" + shownRole.name
      : "你查验的" + targetLabel + "是" + shownRole.name;
    const target = state.players.find(
      (player) => player.id === singleSkillTargetId,
    );
    const actualRole = getRole(target?.roleId ?? "");
    const caveats = target && ["recluse", "spy"].includes(target.roleId)
      ? [`${actualRole.name}可能登记为其他阵营或角色`]
      : [];
    if (!(await confirmSkillResult({
      title: `确认发送${currentRole.name}角色信息？`,
      sendLines: [`查验目标：${targetLabel}`, `发送角色：${shownRole.name}`],
      sentMatchesBaseline: target
        ? canRegisterAsRole(target.roleId, revealedSkillRoleId, getRole)
        : false,
      sentMatchesStrictBaseline: target?.roleId === revealedSkillRoleId,
      baseline: target
        ? `${targetLabel}的真实身份是${actualRole.name}`
        : "未找到查验目标",
      caveats,
    }))) return;
    void submitSkill(body);
  };

  const notifyRavenkeeperDeath = async () => {
    if (!selectedPlayer || currentRole?.id !== "ravenkeeper" || !canUseSkill) {
      return;
    }
    if (selectedPlayer.alive) {
      const notified = await onSetPlayerAlive(selectedPlayer.id, false);
      if (!notified) setSendError("死亡状态或通知发送失败，请稍后重试");
      return;
    }
    await submitSkillToPlayer(
      selectedPlayer.id,
      "ravenkeeper",
      ravenkeeperDeathNotice,
      false,
    );
  };

  const notifyGodfatherRevenge = async () => {
    if (
      !selectedPlayer ||
      currentRole?.id !== "godfather" ||
      state.round <= 1 ||
      !canUseSkill
    ) {
      return;
    }
    if (!window.confirm("确认今天有外来者死亡，并通知教父发动能力？")) {
      return;
    }
    await submitSkillToPlayer(
      selectedPlayer.id,
      "godfather",
      triggeredAbilityNotices.godfather,
      false,
    );
  };

  const sendSpyGrimoire = () => {
    const snapshot = [...state.players]
      .sort((left, right) => left.seat - right.seat)
      .map((player) => {
        const disguise = player.drunkRoleId ? " / 展示" + getRole(player.drunkRoleId).name : "";
        const deathMark = player.alive ? "" : " 死亡";
        return formatSeat(player.seat) + " " + getRole(player.roleId).name + disguise + deathMark;
      })
      .join("；");
    const actionLines = getSpyNightActionLines(
      state.players,
      nightMessages,
      state.round,
    );
    const actionSummary = actionLines.length
      ? `本晚行动：\n${actionLines.map((line) => `- ${line}`).join("\n")}`
      : "本晚行动：暂无已记录行动";
    void submitSkill(`当前魔典：${snapshot}\n\n${actionSummary}`);
  };

  const sendScarletWomanResult = async (triggered: boolean) => {
    const aliveCount = state.players.filter((player) => player.alive).length;
    const aliveBeforeDemonDeath = aliveCount + 1;
    const deadRecluses = state.players.filter(
      (player) => !player.alive && player.roleId === "recluse",
    );
    const inheritedDemon = getRole(scarletDemonRoleId);
    const abilityHasEffect = selectedAbilityIssueLabels.length === 0;
    const trueBaselineTriggered =
      aliveBeforeDemonDeath >= 5 && deadDemonPlayers.length > 0;
    const recluseCouldTrigger =
      aliveBeforeDemonDeath >= 5 && deadRecluses.length > 0;
    const resultIsCompatible =
      !abilityHasEffect ||
      (trueBaselineTriggered
        ? triggered
        : recluseCouldTrigger
          ? true
          : !triggered);
    if (triggered && inheritedDemon.team !== "恶魔") return;
    if (!(await confirmSkillResult({
      title: "确认发送红唇女郎继承结果？",
      sendLines: [
        `发送结果：${triggered ? `已继承${inheritedDemon.name}能力` : "本晚未触发恶魔继承"}`,
      ],
      sentMatchesBaseline: resultIsCompatible,
      baseline: `${aliveCount} 名玩家当前存活，按恶魔死亡前计为 ${aliveBeforeDemonDeath} 名；${
        deadDemonPlayers.length
          ? `已死亡的真实恶魔为${deadDemonPlayers
              .map((player) => `${formatSeat(player.seat)} ${getRole(player.roleId).name}`)
              .join("、")}`
          : "没有真实恶魔死亡"
      }，按真实身份基准${trueBaselineTriggered ? "应触发继承" : "不应触发继承"}`,
      caveats: deadRecluses.length
        ? [
            `${deadRecluses
              .map((player) => formatSeat(player.seat))
              .join("、")}是陌客，可能被登记为恶魔并影响继承判定`,
          ]
        : [],
    }))) return;
    const sent = await submitSkill(
      !abilityHasEffect
        ? "本晚能力失效，未继承恶魔"
        : triggered
        ? `已继承${inheritedDemon.name}能力`
        : "本晚未触发恶魔继承",
    );
    if (
      !sent ||
      !abilityHasEffect ||
      !triggered ||
      !selectedPlayer ||
      selectedPlayer.roleId !== "scarlet-woman"
    ) return;
    onUpdate({
      players: state.players.map((player) =>
        player.id === selectedPlayer.id
          ? {
              ...player,
              roleId: inheritedDemon.id,
              drunkRoleId: "",
              identityMessage: `你已继承${inheritedDemon.name}身份。`,
            }
          : player,
      ),
    });
  };

  const sendGrandmotherInfo = async () => {
    if (!singleSkillTargetId || !revealedSkillRoleId) return;
    const target = state.players.find(
      (player) => player.id === singleSkillTargetId,
    );
    const targetLabel = getNightSeatLabel(singleSkillTargetId);
    const shownRole = getRole(revealedSkillRoleId);
    const actualRole = getRole(target?.roleId ?? "");
    if (!(await confirmSkillResult({
      title: "确认发送祖母首夜信息？",
      sendLines: [
        `孙辈玩家：${targetLabel}`,
        `发送角色：${shownRole.name}`,
      ],
      sentMatchesBaseline: target
        ? canRegisterAsRole(target.roleId, revealedSkillRoleId, getRole)
        : false,
      sentMatchesStrictBaseline: target?.roleId === revealedSkillRoleId,
      baseline: target
        ? `${targetLabel}的真实身份是${actualRole.name}，真实阵营为${["镇民", "外来者"].includes(actualRole.team) ? "善良" : "邪恶"}`
        : "未找到选择的孙辈玩家",
      caveats: target?.roleId === "spy"
        ? ["间谍可能被登记为善良角色及相应角色"]
        : [],
    }))) return;
    const sent = await submitSkill(
      `你的孙辈是${targetLabel}，角色是${shownRole.name}`,
    );
    if (!sent || !selectedPlayer || !target) return;
    const grandchildNote: PlayerNoteEntry = {
      id: `${grandmotherGrandchildNotePrefix}${target.id}`,
      body: `祖母孙辈：${targetLabel} ${shownRole.name}`,
      createdAt: new Date().toISOString(),
      stage: currentStageLabel,
    };
    onUpdate({
      players: state.players.map((player) =>
        player.id === selectedPlayer.id
          ? {
              ...player,
              notes: serializePlayerNotes([
                grandchildNote,
                ...parsePlayerNotes(player.notes).filter(
                  (note) => !note.id.startsWith(grandmotherGrandchildNotePrefix),
                ),
              ]),
            }
          : player,
      ),
    });
  };

  const selectRandomGrandchild = () => {
    if (!grandchildCandidates.length) return;
    const alternatives = grandchildCandidates.filter(
      (player) => player.id !== singleSkillTargetId,
    );
    const pool = alternatives.length ? alternatives : grandchildCandidates;
    const randomGrandchild = pool[Math.floor(Math.random() * pool.length)];
    const goodRoles = getScriptRoles(state.scriptId).filter((role) =>
      ["镇民", "外来者"].includes(role.team),
    );
    const shownRoleId = randomGrandchild.roleId === "spy"
      ? goodRoles[Math.floor(Math.random() * goodRoles.length)]?.id ?? ""
      : randomGrandchild.roleId;
    setSingleSkillTargetId(randomGrandchild.id);
    setRevealedSkillRoleId(shownRoleId);
  };

  const resolveGrandmotherDeath = async (triggered: boolean) => {
    const sent = await submitSkill(
      selectedAbilityIssueLabels.length
        ? "本晚祖母能力失效，未触发同死"
        : triggered
        ? "孙辈被恶魔杀死，祖母同时死亡"
        : "本晚孙辈未被恶魔杀死",
    );
    if (
      sent &&
      !selectedAbilityIssueLabels.length &&
      triggered &&
      selectedPlayer?.alive
    ) {
      await onSetPlayerAlive(selectedPlayer.id, false);
    }
  };

  const sendFortuneTellerResult = async (hasDemon: boolean) => {
    if (!pairTargetsReady) return;
    const first = getNightSeatLabel(skillTargets.first);
    const second = getNightSeatLabel(skillTargets.second);
    const result = hasDemon ? "有恶魔" : "没有恶魔";
    const targets = [skillTargets.first, skillTargets.second]
      .map((playerId) => state.players.find((player) => player.id === playerId))
      .filter((player): player is Player => Boolean(player));
    const demonTargets = targets.filter(
      (player) => getRole(player.roleId).team === "恶魔",
    );
    const redHerringTargets = targets.filter(isFortuneTellerRedHerring);
    const baselineHasDemon = demonTargets.length > 0 || redHerringTargets.length > 0;
    const baselineReasons = [
      ...demonTargets.map(
        (player) => `${formatSeat(player.seat)}是真实恶魔`,
      ),
      ...redHerringTargets.map(
        (player) => `${formatSeat(player.seat)}是占卜师宿敌`,
      ),
    ];
    const recluseTargets = !baselineHasDemon
      ? targets.filter((player) => player.roleId === "recluse")
      : [];
    if (!(await confirmSkillResult({
      title: "确认发送占卜结果？",
      sendLines: [
        `查验目标：${first}、${second}`,
        `发送结果：${result}`,
      ],
      sentMatchesBaseline: hasDemon === baselineHasDemon || (!baselineHasDemon && hasDemon && recluseTargets.length > 0),
      sentMatchesStrictBaseline: hasDemon === baselineHasDemon,
      baseline: baselineHasDemon
        ? `应为“有恶魔”（${baselineReasons.join("、")}）`
        : "两名目标均非真实恶魔，也不是占卜师宿敌，应为“没有恶魔”",
      caveats: recluseTargets.length
        ? [`${recluseTargets.map((player) => formatSeat(player.seat)).join("、")}是陌客，可被登记为恶魔`]
        : [],
    }))) return;

    void submitSkill(
      `本晚查验${first}和${second}：${result}`,
    );
  };

  const sendChambermaidResult = async (reportedCount: number) => {
    if (!pairTargetsReady) return;
    const targets = [skillTargets.first, skillTargets.second]
      .map((playerId) =>
        state.players.find((player) => player.id === playerId),
      )
      .filter((player): player is Player => Boolean(player));
    if (targets.length !== 2) return;

    const assessments = targets.map((player) => {
      const philosopherAbilityRoleId = getPhilosopherAbilityRoleId(player);
      const disguisedAbilityRoleId =
        (player.roleId === "drunk" ||
          player.roleId === "marionette" ||
          player.roleId === "lunatic") &&
        player.drunkRoleId
          ? player.drunkRoleId
          : "";
      const abilityRoleId =
        philosopherAbilityRoleId || disguisedAbilityRoleId || player.roleId;
      const hasCurrentRoundActivity = hasChambermaidAbilityActivity(
        player.id,
        abilityRoleId,
        (round) => round === state.round,
      );
      const hasPreviousActivity = hasChambermaidAbilityActivity(
        player.id,
        abilityRoleId,
        (round) => round < state.round,
      );
      const philosopherUsedThisRound =
        player.roleId === "philosopher" &&
        hasChambermaidAbilityActivity(
          player.id,
          "philosopher",
          (round) => round === state.round,
        );
      const assessment = assessChambermaidWake({
        trueRoleId: player.roleId,
        abilityRoleId,
        alive: player.alive,
        round: state.round,
        hasCurrentRoundActivity,
        hasPreviousActivity,
        philosopherUsedThisRound,
      });
      const shownRoleId = player.drunkRoleId;
      const roleLabel = philosopherAbilityRoleId
        ? `哲学家→${getRole(philosopherAbilityRoleId).name}`
        : (player.roleId === "drunk" ||
            player.roleId === "marionette" ||
            player.roleId === "lunatic") &&
            shownRoleId
          ? `${getRole(player.roleId).name}（展示${getRole(shownRoleId).name}）`
          : getRole(player.roleId).name;
      return { player, roleLabel, assessment };
    });

    const definiteWakeCount = assessments.filter(
      ({ assessment }) => assessment.status === "woke",
    ).length;
    const conditionalAssessments = assessments.filter(
      ({ assessment }) => assessment.status === "conditional",
    );
    const maximumWakeCount =
      definiteWakeCount + conditionalAssessments.length;
    const sentMatchesBaseline =
      reportedCount >= definiteWakeCount && reportedCount <= maximumWakeCount;
    const detail = assessments
      .map(({ player, roleLabel, assessment }) => {
        const statusLabel =
          assessment.status === "woke"
            ? "计入"
            : assessment.status === "conditional"
              ? "条件计入"
              : "不计";
        return `${formatSeat(player.seat)} ${roleLabel}：${statusLabel}（${assessment.reason}）`;
      })
      .join("；");
    const baseline =
      definiteWakeCount === maximumWakeCount
        ? `按当前夜晚角色规则应为 ${definiteWakeCount} 人。${detail}`
        : `确定 ${definiteWakeCount} 人，另有 ${conditionalAssessments.length} 名条件角色，合理范围为 ${definiteWakeCount}–${maximumWakeCount} 人。${detail}`;
    const first = getNightSeatLabel(skillTargets.first);
    const second = getNightSeatLabel(skillTargets.second);

    if (!(await confirmSkillResult({
      title: "确认发送侍女查验结果？",
      sendLines: [
        `查验目标：${first}、${second}`,
        `发送结果：${reportedCount} 人因自身能力醒来`,
      ],
      sentMatchesBaseline,
      sentMatchesStrictBaseline:
        definiteWakeCount === maximumWakeCount
          ? reportedCount === definiteWakeCount
          : null,
      baseline,
      caveats: conditionalAssessments.map(
        ({ player, assessment }) =>
          `${formatSeat(player.seat)}：${assessment.reason}，需以上帝本晚实际是否唤醒为准`,
      ),
    }))) return;

    void submitSkill(
      `你选择的${first}和${second}中，有 ${reportedCount} 人因自身能力醒来`,
    );
  };

  const sendJugglerResult = async (count: number) => {
    if (!hasJugglerSubmission) {
      if (
        !window.confirm(
          "玩家尚未通过系统提交首日猜测，无法自动核对。确认按上帝线下记录发送该数字？",
        )
      ) {
        return;
      }
      void submitSkill(`你在首日的公开猜测中猜对了 ${count} 个`);
      return;
    }
    const registrationRows = jugglerGuessRows.filter(
      (guess) =>
        guess.target && ["recluse", "spy"].includes(guess.target.roleId),
    );
    const detail = jugglerGuessRows.length
      ? jugglerGuessRows
          .map(
            (guess, index) =>
              `${index + 1}. ${
                guess.target ? formatSeat(guess.target.seat) : "未知座位"
              }猜${guess.guessedRole.name}，实际为${
                guess.actualRole.name
              }（${guess.correct ? "正确" : "错误"}）`,
          )
          .join("；")
      : "玩家提交了 0 项猜测";
    if (
      !(await confirmSkillResult({
        title: "确认发送杂耍艺人结果？",
        sendLines: [
          `玩家共提交 ${jugglerGuessRows.length} 项猜测`,
          `发送结果：猜对 ${count} 个`,
        ],
        sentMatchesBaseline: jugglerResultOptions.includes(count),
        sentMatchesStrictBaseline: count === calculatedJugglerResult,
        baseline: `${detail}；按登记规则可猜对 ${jugglerResultOptions.join("、")} 个（按真实身份为 ${calculatedJugglerResult} 个）`,
        caveats: registrationRows.length
          ? [
              `${registrationRows
                .map(
                  (guess) =>
                    `${formatSeat(guess.target?.seat)} ${
                      guess.actualRole.name
                    }`,
                )
                .join("、")}可能登记为其他角色`,
            ]
          : [],
      }))
    ) {
      return;
    }
    void submitSkill(`你在首日的公开猜测中猜对了 ${count} 个`);
  };
  const sendOracleResult = async (count: number) => {
    if (!Number.isInteger(count) || count < 0) {
      setSendError("神谕者结果必须是大于或等于 0 的整数");
      return;
    }
    const registrationRange =
      oracleAssessment.minimumRegisteredEvil ===
      oracleAssessment.maximumRegisteredEvil
        ? `${oracleAssessment.minimumRegisteredEvil}`
        : `${oracleAssessment.minimumRegisteredEvil}–${oracleAssessment.maximumRegisteredEvil}`;
    if (!(await confirmSkillResult({
      title: "确认发送神谕者结果？",
      sendLines: [
        `发送结果：全部 ${oracleAssessment.deadCount} 名死亡玩家中，有 ${count} 名邪恶玩家`,
      ],
      sentMatchesBaseline: isOracleResultCompatible(count, oracleAssessment),
      sentMatchesStrictBaseline: count === oracleAssessment.trueEvilCount,
      baseline: `死亡玩家共 ${oracleAssessment.deadCount} 名；按登记规则应为 ${registrationRange} 名邪恶玩家（按真实阵营为 ${oracleAssessment.trueEvilCount} 名）`,
      caveats: oracleAssessment.registrationExceptions.map(
        (exception) =>
          `${formatSeat(exception.seat)} ${exception.roleName}：${exception.effect}`,
      ),
    }))) return;
    void submitSkill(`死亡玩家中有 ${count} 名邪恶玩家`);
  };

  const sendGamblerResult = async (reportedCorrect: boolean) => {
    const target = state.players.find(
      (player) => player.id === latestPlayerSkillChoice?.playerIds[0],
    );
    const guessedRole = getRole(
      latestPlayerSkillChoice?.roleIdChoice ?? "",
    );
    const actualRole = getRole(target?.roleId ?? "");
    const baselineCorrect = Boolean(
      target && latestPlayerSkillChoice?.roleIdChoice === target.roleId,
    );
    const registrationCompatible = Boolean(
      target &&
        canRegisterAsRole(
          target.roleId,
          latestPlayerSkillChoice?.roleIdChoice ?? "",
          getRole,
        ),
    );
    const correctOptions = registrationCompatible
      ? target && ["recluse", "spy"].includes(target.roleId)
        ? [false, true]
        : [true]
      : [false];
    const targetLabel = target ? formatSeat(target.seat) : "未知目标";
    if (!(await confirmSkillResult({
      title: "确认发送赌徒判定？",
      sendLines: [
        `玩家猜测：${targetLabel}是${guessedRole.name}`,
        `发送结果：${reportedCorrect ? "正确，赌徒存活" : "错误，赌徒死亡"}`,
      ],
      sentMatchesBaseline: correctOptions.includes(reportedCorrect),
      baseline: target
        ? `${targetLabel}的真实身份是${actualRole.name}，按真实身份猜测${baselineCorrect ? "正确" : "错误"}；按登记规则可判为${correctOptions.map((option) => option ? "正确" : "错误").join("或")}`
        : "未找到玩家选择的目标",
      caveats: target && ["recluse", "spy"].includes(target.roleId)
        ? [`${actualRole.name}可能登记为其他角色`]
        : [],
    }))) return;
    const sent = await submitSkill(
      `${latestPlayerSkillChoice?.summary ?? "本晚猜测"}：${reportedCorrect ? "正确，赌徒存活" : "错误，赌徒死亡"}`,
    );
    if (
      sent &&
      !selectedAbilityIssueLabels.length &&
      !reportedCorrect &&
      selectedPlayer?.alive
    ) {
      await onSetPlayerAlive(selectedPlayer.id, false);
    }
  };

  const sendAlignmentResult = async (reportedGood: boolean) => {
    if (!currentRole || (currentRole.id !== "moonchild" && currentRole.id !== "klutz")) return;
    const target = state.players.find(
      (player) => player.id === latestPlayerSkillChoice?.playerIds[0],
    );
    const actualRole = getRole(target?.roleId ?? "");
    const abilityHasEffect = selectedAbilityIssueLabels.length === 0;
    const baselineGood = Boolean(
      target && ["镇民", "外来者"].includes(actualRole.team),
    );
    const targetLabel = target ? formatSeat(target.seat) : "未知目标";
    const outcome = !abilityHasEffect
      ? "能力失效，目标不会因此死亡或导致阵营落败"
      : currentRole.id === "moonchild"
      ? reportedGood
        ? "目标为善良，今晚死亡"
        : "目标不按善良判定，不会因此死亡"
      : reportedGood
        ? "目标为善良，游戏继续"
        : "目标为邪恶，你的阵营落败";
    if (!(await confirmSkillResult({
      title: `确认发送${currentRole.name}判定？`,
      sendLines: [`选择目标：${targetLabel}`, `发送结果：${outcome}`],
      sentMatchesBaseline: !abilityHasEffect || (target
        ? reportedGood
          ? canRegisterAsGood(target.roleId, actualRole.team)
          : canRegisterAsEvil(target.roleId, actualRole.team)
        : false),
      baseline: target
        ? `${targetLabel}的真实身份是${actualRole.name}，真实阵营为${baselineGood ? "善良" : "邪恶"}`
        : "未找到玩家选择的目标",
      caveats: target && ["recluse", "spy"].includes(target.roleId)
        ? [`${actualRole.name}可能改变善恶登记`]
        : [],
    }))) return;
    const sent = await submitSkill(
      currentRole.id === "moonchild"
        ? `${latestPlayerSkillChoice?.summary ?? "选择目标"}：能力已完成夜间结算`
        : `${latestPlayerSkillChoice?.summary ?? "选择目标"}：${outcome}`,
    );
    if (
      sent &&
      abilityHasEffect &&
      currentRole.id === "moonchild" &&
      reportedGood &&
      target?.alive
    ) {
      await onSetPlayerAlive(target.id, false);
    }
  };

  const sendTownCrierResult = async (reportedYes: boolean) => {
    const nominators = townCrierNominators.length
      ? townCrierNominators
          .map((player) => `${formatSeat(player.seat)} ${getRole(player.roleId).name}`)
          .join("、")
      : "今天无人发起提名";
    if (!(await confirmSkillResult({
      title: "确认发送城镇公告员结果？",
      sendLines: [`发送结果：${reportedYes ? "是" : "否"}`],
      sentMatchesBaseline: townCrierResultOptions.has(reportedYes),
      sentMatchesStrictBaseline: reportedYes === townCrierActualYes,
      baseline: `当天提名者：${nominators}；按真实身份应为${townCrierActualYes ? "是" : "否"}`,
      caveats: townCrierNominators.some((player) =>
        ["recluse", "spy", "marionette"].includes(player.roleId),
      )
        ? ["陌客、间谍或提线木偶可能改变本次爪牙登记"]
        : [],
    }))) return;
    void submitSkill(`今天${reportedYes ? "有" : "没有"}爪牙发起提名`);
  };

  const sendSeamstressResult = async (reportedSame: boolean) => {
    if (!pairTargetsReady) return;
    const targets = [skillTargets.first, skillTargets.second]
      .map((playerId) => state.players.find((player) => player.id === playerId))
      .filter((player): player is Player => Boolean(player));
    if (targets.length !== 2) return;
    const actualSame =
      ["镇民", "外来者"].includes(getRole(targets[0].roleId).team) ===
      ["镇民", "外来者"].includes(getRole(targets[1].roleId).team);
    const flexible = targets.some((player) =>
      ["recluse", "spy"].includes(player.roleId),
    );
    if (!(await confirmSkillResult({
      title: "确认发送女裁缝结果？",
      sendLines: [
        `查验目标：${getNightSeatLabel(targets[0].id)}、${getNightSeatLabel(targets[1].id)}`,
        `发送结果：阵营${reportedSame ? "相同" : "不同"}`,
      ],
      sentMatchesBaseline: flexible || reportedSame === actualSame,
      sentMatchesStrictBaseline: reportedSame === actualSame,
      baseline: `${formatSeat(targets[0].seat)}为${getRole(targets[0].roleId).team}，${formatSeat(targets[1].seat)}为${getRole(targets[1].roleId).team}；按真实阵营应为${actualSame ? "相同" : "不同"}`,
      caveats: flexible ? ["陌客或间谍可能改变善恶阵营登记"] : [],
    }))) return;
    void submitSkill(
      `你选择的${getNightSeatLabel(targets[0].id)}和${getNightSeatLabel(targets[1].id)}阵营${reportedSame ? "相同" : "不同"}`,
    );
  };

  const resolveGossip = async (statementIsTrue: boolean) => {
    if (!latestPlayerSkillChoice?.statement) {
      setSendError("造谣者尚未提交今天的公开声明");
      return;
    }
    if (
      statementIsTrue &&
      selectedAbilityIssueLabels.length === 0 &&
      !singleSkillTargetId
    ) {
      setSendError("请选择一名玩家结算额外死亡");
      return;
    }
    if (
      !window.confirm(
        `公开声明：${latestPlayerSkillChoice.statement}\n\n确认按“${statementIsTrue ? "真实" : "虚假"}”结算？`,
      )
    ) return;
    const sent = await submitSkill("你今天的公开声明已完成夜间结算");
    if (
      sent &&
      statementIsTrue &&
      selectedAbilityIssueLabels.length === 0
    ) {
      const target = state.players.find(
        (player) => player.id === singleSkillTargetId,
      );
      if (target?.alive) {
        const died = await onSetPlayerAlive(target.id, false);
        if (!died) setSendError("目标受到死亡保护，本次额外死亡未发生");
      }
    }
  };

  const resolveBarberSwap = async (swap: boolean) => {
    if (!selectedPlayer || currentRole?.id !== "barber") return;
    const first = state.players.find((player) => player.id === skillTargets.first);
    const second = state.players.find((player) => player.id === skillTargets.second);
    if (swap && (!first || !second || first.id === second.id)) return;
    if (
      swap &&
      (!barberSwapCandidates.some((player) => player.id === first?.id) ||
        !barberSwapCandidates.some((player) => player.id === second?.id))
    ) {
      setSendError("理发师交换不能选择另一名恶魔");
      return;
    }
    const description = swap && first && second
      ? `${formatSeat(first.seat)} ${getRole(first.roleId).name}与${formatSeat(second.seat)} ${getRole(second.roleId).name}交换角色`
      : "恶魔放弃理发师角色交换";
    if (!window.confirm(`确认${description}？`)) return;
    const sent = room
      ? await submitSkill("理发师能力已完成结算")
      : true;
    if (!sent) return;
    onUpdate({
      players: state.players.map((player) => {
        const notes = parsePlayerNotes(player.notes).map((note) =>
          player.id === selectedPlayer.id &&
          note.id.startsWith(barberDeathNotePrefix) &&
          !note.resolved
            ? { ...note, resolved: true }
            : note,
        );
        if (!swap || !first || !second) {
          return { ...player, notes: serializePlayerNotes(notes) };
        }
        if (player.id === first.id) {
          return {
            ...player,
            roleId: second.roleId,
            drunkRoleId: second.drunkRoleId,
            identityMessage: `你的角色已因理发师能力变为${getRole(second.roleId).name}。`,
            notes: serializePlayerNotes(notes),
          };
        }
        if (player.id === second.id) {
          return {
            ...player,
            roleId: first.roleId,
            drunkRoleId: first.drunkRoleId,
            identityMessage: `你的角色已因理发师能力变为${getRole(first.roleId).name}。`,
            notes: serializePlayerNotes(notes),
          };
        }
        return { ...player, notes: serializePlayerNotes(notes) };
      }),
    });
  };

  return (
    <div className="night-layout">
      <section className="night-main">
        <section className="night-action-section">
          <div className="panel-heading night-action-heading">
            <div>
              <p className="eyebrow">NIGHT ORDER · {getGameStageLabel(state.phase, state.round)}</p>
<h2>夜晚行动 <small className="night-progress">{nightActions.length ? `${state.nightIndex + 1} / ${nightActions.length}` : ""}</small></h2>
            </div>
            <div className="night-nav">
              <button className="icon-button" onClick={() => onChangeNight(-1)} disabled={!nightActions.length} title="上一个行动" aria-label="上一个行动"><ChevronLeft size={17} /></button>
              <button className="icon-button" onClick={() => onChangeNight(1)} disabled={!nightActions.length} title="下一个行动" aria-label="下一个行动"><ChevronRight size={17} /></button>
            </div>
          </div>
          {poisonedPlayerStatuses.length ? (
            <div className="night-persistent-status" role="status">
              <Biohazard size={17} />
              <strong>当前中毒</strong>
              <div>
                {poisonedPlayerStatuses.map(({ player, mark }) => (
                  <span key={player.id}>
                    {formatSeat(player.seat)} {getRole(player.roleId).name}
                    <small>{mark.label}</small>
                  </span>
                ))}
              </div>
            </div>
          ) : null}
          {currentAction ? (
            <div className="night-list" ref={nightListRef} aria-label="夜晚行动顺序">
              {nightActions.map((action, index) => {
                const statusMarks = action.playerId
                  ? nightStatusByPlayerId.get(action.playerId) ?? []
                  : [];
                const isDead = statusMarks.some((mark) => mark.kind === "dead");
                return (
                  <button
                    className={[
                      "night-row",
                      state.nightIndex === index ? "active" : "",
                      isDead ? "is-dead" : "",
                      action.setupOnly ? "is-setup-only" : "",
                      statusMarks.some((mark) => mark.kind === "poisoned")
                        ? "is-poisoned"
                        : "",
                    ]
                      .filter(Boolean)
                      .join(" ")}
                    key={`${action.id}-${action.playerId ?? "na"}-${index}`}
                    disabled={!action.canAct}
                    aria-pressed={state.nightIndex === index}
                    onClick={() => onSelectNight(index)}
                  >
                    <span
                      className={`mini-role-icon ${teamLabels[action.role.team]}`}
                    >
                      <RoleIcon roleId={action.role.id} size={16} />
                    </span>
                    <span className="night-role-name">
                      <span className="night-role-title">
                        <span>{action.name}</span>
                        {action.seat ? (
                          <small className="night-role-seat">
                            {formatSeat(action.seat)}
                          </small>
                        ) : null}
                      </span>
                      {action.isPhilosopherAbility ? (
                        <b className="night-role-truth">
                          哲学家获得 · 真实：{action.actualRole.name}
                        </b>
                      ) : action.isDisguised ? (
                        <b className="night-role-truth">
                          真实：{action.actualRole.name}
                        </b>
                      ) : null}
                      {statusMarks.length ? (
                        <span className="night-status-marks" aria-label="状态标记">
                          {statusMarks.map((mark) => (
                            <b
                              className={`night-status-mark kind-${mark.kind}`}
                              key={mark.key}
                              title={mark.label}
                            >
                              {mark.label}
                            </b>
                          ))}
                        </span>
                      ) : null}
                    </span>
                    <span className="night-role-team">
                      {action.setupOnly ? "主持设置" : action.role.team}
                    </span>
                    {state.nightIndex === index ? (
                      <span className="on-air">
                        {action.setupOnly ? "设置中" : "进行中"}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="empty-state compact">
              <div className="empty-glyph"><MoonStar size={26} /></div>
              <h3>还没有可执行的夜晚行动</h3>
              <p>在魔典里添加玩家并分配角色，夜晚顺序会自动生成。</p>
            </div>
          )}
        </section>
        {currentRole ? (
          <>
            <section className="night-current-role-section">
              <div className="night-current-role-header">
                <div className="night-current-role-heading">
                  <span
                    className={`mini-role-icon ${teamLabels[currentRole.team]}`}
                  >
                    <RoleIcon roleId={currentRole.id} size={22} />
                  </span>
                  <div>
                    <p className="eyebrow">CURRENT NIGHT ROLE</p>
                    <h3>当前行动 · {currentAction?.name ?? currentRole.name}</h3>
                    <small>{currentRole.short}</small>
                    {currentSkillDefinition ? (
                      <span className="night-role-interaction">
                        {currentSkillDefinition.phase} · {currentSkillDefinition.interaction}
                      </span>
                    ) : null}
                  </div>
                </div>
                {currentAction?.setupOnly ? (
                  <div className="night-host-only-action">
                    <BookOpen size={16} />
                    <span>
                      <strong>主持人设置</strong>
                      <small>不唤醒玩家，也不向诺-达鲷发送邻位身份</small>
                    </span>
                  </div>
                ) : <label className="night-chat-recipient">
                  <span>技能接收玩家</span>
                  <CompactSelect
                    value={targetPlayerId}
                    onChange={(event) => setTargetPlayerId(event.target.value)}
                    disabled={!rolePlayers.length || sending}
                  >
                    {rolePlayers.map((player) => {
                      const roomPlayer = roomPlayersById.get(player.id);
                      const playerName =
                        roomPlayer?.is_claimed && roomPlayer.name
                          ? roomPlayer.name
                          : "未入座";
                      const actualRole = getRole(player.roleId);
                      const visibleRole = getRole(
                        getPlayerVisibleRoleId(
                          player.roleId,
                          player.drunkRoleId,
                        ),
                      );
                      const roleLabel =
                        actualRole.id === visibleRole.id
                          ? visibleRole.name
                          : `${visibleRole.name}（真实：${actualRole.name}）`;
                      return (
                        <option key={player.id} value={player.id}>
                          {formatSeat(player.seat)}
                          {` · ${playerName} · ${roleLabel}`}
                        </option>
                      );
                    })}
                  </CompactSelect>
                </label>}
              </div>
              {selectedPlayerHasNoShownAbility ? (
                <div className="night-disguise-warning">
                  <AlertTriangle size={14} />
                  <span>
                    该玩家真实身份是{getRole(selectedPlayer?.roleId ?? "drunk").name}，
                    展示能力不会产生真实效果；可以发送误导信息，但不要实际改变其他玩家状态。
                  </span>
                </div>
              ) : null}
            {currentRole.id === "fortune-teller" ? (
              <div className="fortune-teller-setting">
                <div>
                  <Target size={15} />
                  <span>
                    <strong>占卜师宿敌</strong>
                    <small>该善良玩家始终被占卜师视为恶魔</small>
                  </span>
                </div>
                <div className="fortune-teller-setting-control">
                  <CompactSelect
                    value={redHerringPlayerId}
                    onChange={(event) => updateRedHerring(event.target.value)}
                    aria-label="选择占卜师宿敌"
                  >
                    <option value="">尚未设置</option>
                    {redHerringCandidates.map((player) => (
                      <option value={player.id} key={player.id}>
                        {getNightPlayerLabel(player.id)}
                      </option>
                    ))}
                  </CompactSelect>
                  <button
                    className="icon-button"
                    title="随机选择一名善良玩家"
                    aria-label="随机选择占卜师宿敌"
                    disabled={!redHerringCandidates.length}
                    onClick={() => {
                      const player =
                        redHerringCandidates[
                          Math.floor(
                            Math.random() * redHerringCandidates.length,
                          )
                        ];
                      if (player) updateRedHerring(player.id);
                    }}
                  >
                    <Dices size={15} />
                  </button>
                </div>
              </div>
            ) : null}

            <div className="night-skill-composer">
              {currentRole.id === "washerwoman" ||
              currentRole.id === "librarian" ||
              currentRole.id === "investigator" ? (
                <div className="night-skill-panel">
                <div className="night-skill-panel-heading">
                    <div className="night-skill-heading-title">
                      <span>
                        <ScrollText size={14} />
                        {currentRole.name}技能
                      </span>
                      <small>{currentRole.short}</small>
                    </div>
                    <div className="night-skill-heading-actions">
                      <button
                        className="secondary-button night-skill-reroll"
                        disabled={sending || state.players.length < 2}
                        onClick={generateAutomaticPairSkill}
                      >
                        <Dices size={13} />
                        重新生成
                      </button>
                    </div>
                  </div>
                  {currentRole.id === "librarian" || currentRole.id === "investigator" ? (
                    <div className="night-skill-mode">
                      <button
                        className={!librarianNoOutsider ? "active" : ""}
                        onClick={() => setLibrarianNoOutsider(false)}
                      >
                        展示{currentRole.id === "librarian" ? "外来者" : "爪牙"}
                      </button>
                      <button
                        className={librarianNoOutsider ? "active" : ""}
                        onClick={() => setLibrarianNoOutsider(true)}
                      >
                        没有{currentRole.id === "librarian" ? "外来者" : "爪牙"}
                      </button>
                    </div>
                  ) : null}
                  {!noPairRoleInPlay ? (
                    <div className="night-skill-fields">
                      <div className="night-skill-target-grid">
                        <CompactSelect
                          value={skillTargets.first}
                          disabled={sending}
                          aria-label={`${currentRole.name}第一名信息玩家`}
                          onChange={(event) =>
                            setSkillTargets((current) => ({
                              ...current,
                              first: event.target.value,
                            }))
                          }
                        >
                          {fortuneTellerCandidates.map((player) => (
                            <option
                              value={player.id}
                              key={player.id}
                              disabled={player.id === skillTargets.second}
                            >
                              {getNightPlayerLabel(player.id)}
                            </option>
                          ))}
                        </CompactSelect>
                        <CompactSelect
                          value={skillTargets.second}
                          disabled={sending}
                          aria-label={`${currentRole.name}第二名信息玩家`}
                          onChange={(event) =>
                            setSkillTargets((current) => ({
                              ...current,
                              second: event.target.value,
                            }))
                          }
                        >
                          {fortuneTellerCandidates.map((player) => (
                            <option
                              value={player.id}
                              key={player.id}
                              disabled={player.id === skillTargets.first}
                            >
                              {getNightPlayerLabel(player.id)}
                            </option>
                          ))}
                        </CompactSelect>
                      </div>
                      <label className="night-skill-role-field">
                        <span>展示角色</span>
                        <CompactSelect
                          value={skillRoleId}
                          disabled={sending}
                          onChange={(event) =>
                            setSkillRoleId(event.target.value)
                          }
                        >
                          {skillRoleOptions.map((role) => (
                            <option value={role.id} key={role.id}>
                              {role.name}
                            </option>
                          ))}
                        </CompactSelect>
                      </label>
                    </div>
                  ) : null}
                  <button
                    className="primary-button night-skill-submit"
                    disabled={
                      !canUseSkill ||
                      (noPairRoleInPlay
                        ? false
                        : !pairTargetsReady || !skillRoleId)
                    }
                    onClick={sendPairRoleSkill}
                  >
                    <Send size={15} />
                    {sendingMode === "skill"
                      ? "发送中"
                      : noPairRoleInPlay
                        ? `发送“没有${currentRole.id === "librarian" ? "外来者" : "爪牙"}”`
                        : "发送技能信息"}
                  </button>
                </div>
              ) : null}
              {currentRole.id === "chef" ? (
                <div className="night-skill-panel compact">
                  <div className="night-skill-panel-heading">
                    <div className="night-skill-heading-title">
                      <span><ScrollText size={14} />厨师结果</span>
                      <small>{currentRole.short}</small>
                    </div>
                  </div>
                  <div className="oracle-summary">
                    <article>
                      <span>真实阵营</span>
                      <strong>{calculatedChefResult}</strong>
                      <small>按当前真实身份计算</small>
                    </article>
                    <article className="registration">
                      <span>可登记结果</span>
                      <strong>{chefResultOptions.join("、")}</strong>
                      <small>已考虑陌客与间谍</small>
                    </article>
                  </div>
                  <div className="oracle-result-editor">
                    <label>
                      <span>准备发送的相邻邪恶对数</span>
                      <div className="oracle-number-field">
                        <button
                          type="button"
                          disabled={!canUseSkill || chefResult <= 0}
                          onClick={() => setChefResult((value) => Math.max(0, value - 1))}
                          aria-label="减少厨师结果"
                        >−</button>
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={chefResult}
                          disabled={!canUseSkill}
                          onChange={(event) => {
                            const nextValue = Number(event.target.value);
                            setChefResult(
                              Number.isFinite(nextValue)
                                ? Math.max(0, Math.trunc(nextValue))
                                : 0,
                            );
                          }}
                          aria-label="厨师发送的相邻邪恶对数"
                        />
                        <button
                          type="button"
                          disabled={!canUseSkill}
                          onClick={() => setChefResult((value) => value + 1)}
                          aria-label="增加厨师结果"
                        >+</button>
                      </div>
                    </label>
                    <button
                      type="button"
                      className="secondary-button oracle-recommend-button"
                      disabled={!canUseSkill}
                      onClick={() => setChefResult(calculatedChefResult)}
                    >采用真实基准</button>
                    <button
                      className="primary-button"
                      disabled={!canUseSkill}
                      onClick={sendChefResult}
                    ><Send size={15} />发送技能信息</button>
                  </div>
                </div>
              ) : null}
              {currentRole.id === "empath" ? (
                <div className="night-skill-panel compact">
                  <div className="night-skill-panel-heading">
                    <div className="night-skill-heading-title">
                      <span>
                        <ScrollText size={14} />
                        共情者结果
                      </span>
                      <small>{currentRole.short}</small>
                    </div>
                  </div>
                  <div className="night-skill-result-grid">
                    {[0, 1, 2].map((count) => (
                      <button
                        className="secondary-button"
                        key={count}
                        disabled={!canUseSkill}
                        onClick={() => sendEmpathResult(count)}
                      >
                        {count}
                        <small>名邪恶</small>
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
              {isMinionInfoAction ? (
                <div className="night-skill-panel compact">
                  <div className="night-skill-panel-heading">
                    <div className="night-skill-heading-title">
                      <span><Users size={14} />爪牙阵营信息</span>
                      <small>向所有已入座且会被唤醒的爪牙发送恶魔与爪牙同伴的座位和身份</small>
                    </div>
                  </div>
                  <div className="night-player-choice"><Skull size={14} /><span>恶魔身份：{demonIdentitySummary}</span></div>
                  <div className="night-player-choice"><Users size={14} /><span>会被唤醒的爪牙：{awakeMinionIdentitySummary}</span></div>
                  <button className="primary-button night-skill-submit" disabled={!room || sending} onClick={() => void sendMinionInfo()}>
                    <Send size={15} />发送完整爪牙信息
                  </button>
                </div>
              ) : null}
              {isDemonInfoAction && !isLunaticDemonInfo ? (
                <div className="night-skill-panel demon-bluff-draft">
                  <div className="demon-bluff-draft-heading">
                    <div><strong>恶魔首夜信息</strong><small>发送三张不在场善良身份，以及所有爪牙的座位和身份</small></div>
                    <button className="icon-button" title="整组重选" aria-label="整组重选不在场身份" disabled={sendingBluffs || availableDemonBluffRoles.length < 3} onClick={() => persistDemonBluffs(chooseRandomBluffs(currentDemonBluffSignature))}><Dices size={16} /></button>
                  </div>
                  <div className="night-player-choice"><Users size={14} /><span>{demonMinionInfoBody}</span></div>
                  {demonBluffRoleIds.length === 3 ? (
                    <div className="demon-bluff-draft-roles">
                      {demonBluffRoleIds.map((roleId, index) => {
                        const role = getRole(roleId);
                        return (
                          <div className="demon-bluff-draft-role" key={`${index}-${roleId}`}>
                            <span className="demon-bluff-draft-icon"><RoleIcon roleId={roleId} size={20} /></span>
                            <CompactSelect value={roleId} disabled={sendingBluffs} aria-label={`第 ${index + 1} 个不在场身份`} onChange={(event) => replaceDemonBluff(index, event.target.value)}>
                              {availableDemonBluffRoles.map((option) => <option value={option.id} key={option.id} disabled={option.id !== roleId && demonBluffRoleIds.includes(option.id)}>{option.name} · {option.team}</option>)}
                            </CompactSelect>
                            <button className="icon-button" title="更换这个身份" aria-label={`更换${role.name}`} disabled={sendingBluffs} onClick={() => replaceDemonBluff(index)}><RotateCcw size={15} /></button>
                          </div>
                        );
                      })}
                    </div>
                  ) : <div className="inline-error">当前剧本中不足三张可用的不在场善良身份</div>}
                  <button className="primary-button demon-bluff-send" disabled={demonInfoAlreadySent || sendingBluffs || !canUseSkill || demonBluffRoleIds.length !== 3} onClick={() => void sendDemonBluffs()}>
                    {demonInfoAlreadySent ? <Check size={15} /> : <Send size={15} />}
                    {demonInfoAlreadySent ? "完整信息已发送" : sendingBluffs ? "发送中" : selectedRoomPlayer?.is_claimed ? "发送完整恶魔信息" : `${currentRole.name}入座后可发送`}
                  </button>
                </div>
              ) : null}
              {isLunaticDemonInfo ? (
                <div className="night-skill-panel compact">
                  <div className="night-skill-panel-heading">
                    <div className="night-skill-heading-title">
                      <span><Skull size={14} />疯子首夜伪装信息</span>
                      <small>按本局爪牙人数编排虚假爪牙，并准备三张善良身份；不要展示真实邪恶阵营。</small>
                    </div>
                  </div>
                  <div className="night-host-only-note">
                    <BookOpen size={14} />
                    <span>请使用下方私密消息手动发送虚假阵营信息，并在后续夜晚把疯子的选择转告真正恶魔。</span>
                  </div>
                </div>
              ) : null}
              {!isDemonInfoAction && (
                currentRole.id === "monk" ||
                currentRole.id === "butler" ||
                currentRole.id === "poisoner" ||
                currentRole.id === "devils-advocate" ||
                (currentRole.id === "imp" && state.round > 1)
              ) ? (
                <div className="night-skill-panel">
                  <div className="night-skill-panel-heading">
                    <div className="night-skill-heading-title">
                      <span><Target size={14} />{currentRole.name}本轮选择</span>
                      <small>{currentRole.short}</small>
                    </div>
                  </div>
                  {latestPlayerSkillChoice ? (
                    <div className="night-player-choice"><Check size={14} /><span>玩家已提交：{latestPlayerSkillChoice.summary}</span></div>
                  ) : (
                    <div className="night-player-choice waiting"><Target size={14} /><span>玩家尚未提交，可由上帝代选</span></div>
                  )}
                  {currentRole.id === "imp" && singleSkillTargetId === selectedPlayer?.id ? (
                    impSuccessorCandidates.length ? (
                      <label className="night-skill-role-field">
                        <span>恶魔继承玩家</span>
                        <CompactSelect value={impSuccessorPlayerId} disabled={sending} aria-label="选择恶魔继承玩家" onChange={(event) => setImpSuccessorPlayerId(event.target.value)}>
                          {impSuccessorCandidates.map((player) => <option value={player.id} key={player.id}>{getNightPlayerLabel(player.id)}</option>)}
                        </CompactSelect>
                      </label>
                    ) : (
                      <div className="night-player-choice waiting"><Target size={14} /><span>没有存活爪牙，自杀后无人继承恶魔身份</span></div>
                    )
                  ) : null}
                  <div className="night-skill-single-row">
                    <CompactSelect value={singleSkillTargetId} disabled={sending} onChange={(event) => setSingleSkillTargetId(event.target.value)} aria-label={currentRole.name + "目标"}>
                      {singleTargetCandidates.map((player) => <option value={player.id} key={player.id}>{getNightPlayerLabel(player.id)}</option>)}
                    </CompactSelect>
                    <button className="primary-button" disabled={!canUseSingleTargetSkill || !singleSkillTargetId || (currentRole.id === "imp" && singleSkillTargetId === selectedPlayer?.id && impSuccessorCandidates.length > 0 && !impSuccessorPlayerId)} onClick={() => void sendSingleTargetSkill()}>
                      <Send size={15} />{sendingMode === "skill" ? "发送中" : "确认并发送"}
                    </button>
                  </div>
                </div>
              ) : null}
              {currentRole.id === "undertaker" || currentRole.id === "ravenkeeper" ? (
                <div className="night-skill-panel">
                  <div className="night-skill-panel-heading">
                    <div className="night-skill-heading-title">
                      <span><ScrollText size={14} />{currentRole.name}角色信息</span>
                      <small>{currentRole.short}</small>
                    </div>
                  </div>
                  {currentRole.id === "ravenkeeper" ? (
                    <>
                      <button
                        className="secondary-button night-ravenkeeper-notify"
                        disabled={!canUseSkill}
                        onClick={() => void notifyRavenkeeperDeath()}
                      >
                        <Skull size={15} />
                        {sendingMode === "skill"
                          ? "通知中"
                          : selectedPlayer?.alive
                            ? "确认夜间死亡并通知"
                            : ravenkeeperDeathNotified
                              ? "再次发送死亡通知"
                              : "发送死亡通知"}
                      </button>
                      <div className={latestPlayerSkillChoice ? "night-player-choice" : "night-player-choice waiting"}>
                        {latestPlayerSkillChoice ? <Check size={14} /> : <Target size={14} />}
                        <span>
                          {latestPlayerSkillChoice
                            ? `玩家已提交：${latestPlayerSkillChoice.summary}`
                            : ravenkeeperDeathNotified
                              ? "已通知玩家死亡，等待玩家选择查验目标"
                              : "请先确认夜间死亡并通知玩家"}
                        </span>
                      </div>
                    </>
                  ) : null}
                  <div className="night-skill-reveal-grid">
                    <label><span>{currentRole.id === "undertaker" ? "被处决玩家" : "查验玩家"}</span><CompactSelect value={singleSkillTargetId} disabled={sending || !canResolveRoleReveal} onChange={(event) => setSingleSkillTargetId(event.target.value)}>{singleTargetCandidates.map((player) => <option value={player.id} key={player.id}>{getNightPlayerLabel(player.id)}</option>)}</CompactSelect></label>
                    <label><span>展示角色</span><CompactSelect value={revealedSkillRoleId} disabled={sending || !canResolveRoleReveal} onChange={(event) => setRevealedSkillRoleId(event.target.value)}>{getScriptRoles(state.scriptId).map((role) => <option value={role.id} key={role.id}>{role.name} · {role.team}</option>)}</CompactSelect></label>
                  </div>
                  <button className="primary-button night-skill-submit" disabled={!canUseSkill || !canResolveRoleReveal || !singleSkillTargetId || !revealedSkillRoleId} onClick={sendRoleRevealSkill}><Send size={15} />{sendingMode === "skill" ? "发送中" : "发送角色信息"}</button>
                </div>
              ) : null}
              {currentRole.id === "spy" ? (
                <div className="night-skill-panel compact">
                  <div className="night-skill-panel-heading"><div className="night-skill-heading-title"><span><BookOpen size={14} />间谍查看魔典</span><small>发送当前所有座位、真实角色、死亡状态与本晚行动</small></div></div>
                  <button className="primary-button night-skill-submit" disabled={!canUseSkill} onClick={sendSpyGrimoire}><Send size={15} />{sendingMode === "skill" ? "发送中" : "发送魔典与行动"}</button>
                </div>
              ) : null}
              {currentRole.id === "scarlet-woman" ? (
                <div className="night-skill-panel compact">
                  <div className="night-skill-panel-heading">
                    <div className="night-skill-heading-title">
                      <span><Skull size={14} />红唇女郎继承</span>
                      <small>恶魔死亡前至少五人存活时，继承死亡恶魔的角色与能力</small>
                    </div>
                  </div>
                  <label className="night-skill-role-field">
                    <span>继承恶魔角色</span>
                    <CompactSelect
                      value={scarletDemonRoleId}
                      disabled={sending}
                      onChange={(event) => setScarletDemonRoleId(event.target.value)}
                    >
                      {scriptDemonRoles.map((role) => (
                        <option value={role.id} key={role.id}>{role.name}</option>
                      ))}
                    </CompactSelect>
                  </label>
                  <div className="night-skill-result-grid fortune-results">
                    <button className="secondary-button" disabled={!canUseSkill} onClick={() => sendScarletWomanResult(false)}>未触发</button>
                    <button className="secondary-button positive" disabled={!canUseSkill || !scarletDemonRoleId} onClick={() => sendScarletWomanResult(true)}>确认继承并更新魔典</button>
                  </div>
                </div>
              ) : null}
              {currentRole.id === "grandmother" ? (
                <div className="night-skill-panel">
                  <div className="night-skill-panel-heading"><div className="night-skill-heading-title"><span><ScrollText size={14} />祖母与孙辈</span><small>{currentRole.short}</small></div></div>
                  {state.round <= 1 || philosopherAbilityJustAcquired ? (
                    <>
                      <div className="night-skill-reveal-grid">
                        <label><span>孙辈玩家</span><CompactSelect value={singleSkillTargetId} disabled={sending} onChange={(event) => setSingleSkillTargetId(event.target.value)}>{grandchildCandidates.map((player) => <option value={player.id} key={player.id}>{getNightPlayerLabel(player.id)}</option>)}</CompactSelect></label>
                        <label><span>展示角色</span><CompactSelect value={revealedSkillRoleId} disabled={sending} onChange={(event) => setRevealedSkillRoleId(event.target.value)}>{getScriptRoles(state.scriptId).filter((role) => ["镇民", "外来者"].includes(role.team)).map((role) => <option value={role.id} key={role.id}>{role.name}</option>)}</CompactSelect></label>
                      </div>
                      <div className="night-skill-footer">
                        <button className="secondary-button night-skill-reroll" disabled={sending || !grandchildCandidates.length} onClick={selectRandomGrandchild}><Dices size={14} />系统随机选择</button>
                        <button className="primary-button night-skill-submit" disabled={!canUseSkill || !singleSkillTargetId || !revealedSkillRoleId} onClick={sendGrandmotherInfo}><Send size={15} />发送孙辈信息</button>
                      </div>
                    </>
                  ) : (
                    <div className="night-skill-result-grid fortune-results">
                      <button className="secondary-button" disabled={!canUseSkill} onClick={() => void resolveGrandmotherDeath(false)}>未触发</button>
                      <button className="secondary-button positive" disabled={!canUseSkill} onClick={() => void resolveGrandmotherDeath(true)}>祖母同死</button>
                    </div>
                  )}
                </div>
              ) : null}
              {currentRole.id === "gambler" ? (
                <div className="night-skill-panel compact">
                  <div className="night-skill-panel-heading"><div className="night-skill-heading-title"><span><Target size={14} />赌徒判定</span><small>{currentRole.short}</small></div></div>
                  <div className={latestPlayerSkillChoice ? "night-player-choice" : "night-player-choice waiting"}><Target size={14} /><span>{latestPlayerSkillChoice ? `玩家已提交：${latestPlayerSkillChoice.summary}` : "玩家尚未提交猜测"}</span></div>
                  <div className="night-skill-result-grid fortune-results">
                    <button className="secondary-button negative" disabled={!canUseSkill || !latestPlayerSkillChoice} onClick={() => sendGamblerResult(true)}>正确</button>
                    <button className="secondary-button positive" disabled={!canUseSkill || !latestPlayerSkillChoice} onClick={() => sendGamblerResult(false)}>错误·死亡</button>
                  </div>
                </div>
              ) : null}
              {currentRole.id === "chambermaid" ? (
                <div className="night-skill-panel compact">
                  <div className="night-skill-panel-heading"><div className="night-skill-heading-title"><span><Target size={14} />侍女查验</span><small>{currentRole.short}</small></div></div>
                  <div className={latestPlayerSkillChoice ? "night-player-choice" : "night-player-choice waiting"}><Target size={14} /><span>{latestPlayerSkillChoice ? `玩家已提交：${latestPlayerSkillChoice.summary}` : "玩家尚未提交，可由上帝代选"}</span></div>
                  <div className="night-skill-target-grid">
                    <CompactSelect value={skillTargets.first} onChange={(event) => setSkillTargets((current) => ({...current, first: event.target.value}))}>{singleTargetCandidates.map((player) => <option value={player.id} key={player.id} disabled={player.id === skillTargets.second}>{getNightPlayerLabel(player.id)}</option>)}</CompactSelect>
                    <CompactSelect value={skillTargets.second} onChange={(event) => setSkillTargets((current) => ({...current, second: event.target.value}))}>{singleTargetCandidates.map((player) => <option value={player.id} key={player.id} disabled={player.id === skillTargets.first}>{getNightPlayerLabel(player.id)}</option>)}</CompactSelect>
                  </div>
                  <div className="night-skill-result-grid">{[0,1,2].map((count) => <button className="secondary-button" key={count} disabled={!canUseSkill || !pairTargetsReady} onClick={() => void sendChambermaidResult(count)}>{count}<small>人醒来</small></button>)}</div>
                </div>
              ) : null}
              {currentRole.id === "philosopher" ? (
                <div className="night-skill-panel compact">
                  <div className="night-skill-panel-heading"><div className="night-skill-heading-title"><span><ScrollText size={14} />哲学家选角</span><small>{currentRole.short}</small></div></div>
                  <div className={latestPlayerSkillChoice ? "night-player-choice" : "night-player-choice waiting"}><Target size={14} /><span>{latestPlayerSkillChoice ? `玩家已提交：${latestPlayerSkillChoice.summary}` : "等待玩家选择善良角色"}</span></div>
                  <button className="primary-button night-skill-submit" disabled={!canUseSkill || !latestPlayerSkillChoice?.roleIdChoice} onClick={() => void confirmPhilosopherAbility()}><Send size={15} />确认获得能力</button>
                </div>
              ) : null}
              {currentRole.id === "juggler" ? (
                <div className="night-skill-panel juggler-host-panel">
                  <div className="night-skill-panel-heading">
                    <div className="night-skill-heading-title">
                      <span>
                        <ScrollText size={14} />
                        杂耍结算
                      </span>
                      <small>自动核对玩家首日提交的全部公开猜测</small>
                    </div>
                  </div>
                  <div
                    className={
                      hasJugglerSubmission
                        ? "night-player-choice"
                        : "night-player-choice waiting"
                    }
                  >
                    <Target size={14} />
                    <span>
                      {hasJugglerSubmission
                        ? latestPlayerSkillChoice?.summary
                        : "玩家尚未通过系统提交；仍可按线下公开猜测手动发送"}
                    </span>
                  </div>
                  {hasJugglerSubmission ? (
                    <>
                      <div className="juggler-host-guesses">
                        {jugglerGuessRows.length ? (
                          jugglerGuessRows.map((guess, index) => (
                            <article
                              className={guess.correct ? "correct" : "incorrect"}
                              key={`${guess.target?.id ?? "missing"}-${guess.guessedRole.id}-${index}`}
                            >
                              <span>{index + 1}</span>
                              <div>
                                <strong>
                                  {guess.target
                                    ? getNightPublicPlayerLabel(guess.target.id)
                                    : "未知玩家"}
                                  <em>猜 {guess.guessedRole.name}</em>
                                </strong>
                                <small>实际身份：{guess.actualRole.name}</small>
                              </div>
                              <b>{guess.correct ? "正确" : "错误"}</b>
                            </article>
                          ))
                        ) : (
                          <p>玩家提交了 0 项猜测。</p>
                        )}
                      </div>
                      <div className="juggler-auto-result">
                        <Check size={15} />
                        <span>
                          自动计算：共猜对
                          <strong>{calculatedJugglerResult}</strong>个
                        </span>
                      </div>
                    </>
                  ) : null}
                  <div className="night-skill-result-grid juggler-results">
                    {[0, 1, 2, 3, 4, 5].map((count) => (
                      <button
                        className={`secondary-button ${
                          hasJugglerSubmission &&
                          count === calculatedJugglerResult
                            ? "active recommended"
                            : ""
                        }`}
                        key={count}
                        disabled={!canUseSkill}
                        onClick={() => void sendJugglerResult(count)}
                      >
                        {count}
                        <small>
                          {hasJugglerSubmission &&
                          count === calculatedJugglerResult
                            ? "自动结果"
                            : "个正确"}
                        </small>
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
              {currentRole.id === "oracle" ? (
                <div className="night-skill-panel oracle-skill-panel">
                  <div className="night-skill-panel-heading">
                    <div className="night-skill-heading-title">
                      <span><ScrollText size={14} />神谕者结果</span>
                      <small>统计全部已死亡玩家中的邪恶人数，不是仅统计本晚死亡玩家。</small>
                    </div>
                  </div>
                  <div className="oracle-summary">
                    <article>
                      <span>死亡玩家</span>
                      <strong>{oracleAssessment.deadCount}</strong>
                      <small>当前累计死亡总数</small>
                    </article>
                    <article>
                      <span>真实邪恶</span>
                      <strong>{oracleAssessment.trueEvilCount}</strong>
                      <small>按当前真实阵营计算</small>
                    </article>
                    <article className="registration">
                      <span>可登记范围</span>
                      <strong>
                        {oracleAssessment.minimumRegisteredEvil ===
                        oracleAssessment.maximumRegisteredEvil
                          ? oracleAssessment.minimumRegisteredEvil
                          : `${oracleAssessment.minimumRegisteredEvil}–${oracleAssessment.maximumRegisteredEvil}`}
                      </strong>
                      <small>已考虑死亡的陌客与间谍</small>
                    </article>
                  </div>
                  {oracleAssessment.registrationExceptions.length ? (
                    <div className="oracle-registration-note">
                      <AlertTriangle size={13} />
                      <span>
                        {oracleAssessment.registrationExceptions
                          .map(
                            (exception) =>
                              `${formatSeat(exception.seat)} ${exception.roleName}${exception.roleId === "recluse" ? "可登记邪恶" : "可登记善良"}`,
                          )
                          .join("；")}
                      </span>
                    </div>
                  ) : null}
                  <div className="oracle-result-editor">
                    <label>
                      <span>准备发送的人数</span>
                      <div className="oracle-number-field">
                        <button
                          type="button"
                          disabled={!canUseSkill || oracleResultDraft <= 0}
                          onClick={() =>
                            setOracleResultDraft((value) => Math.max(0, value - 1))
                          }
                          aria-label="减少神谕者结果"
                        >−</button>
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={oracleResultDraft}
                          disabled={!canUseSkill}
                          onChange={(event) => {
                            const nextValue = Number(event.target.value);
                            setOracleResultDraft(
                              Number.isFinite(nextValue)
                                ? Math.max(0, Math.trunc(nextValue))
                                : 0,
                            );
                          }}
                          aria-label="神谕者发送的邪恶玩家人数"
                        />
                        <button
                          type="button"
                          disabled={!canUseSkill}
                          onClick={() => setOracleResultDraft((value) => value + 1)}
                          aria-label="增加神谕者结果"
                        >+</button>
                      </div>
                    </label>
                    <button
                      type="button"
                      className="secondary-button oracle-recommend-button"
                      disabled={!canUseSkill}
                      onClick={() =>
                        setOracleResultDraft(oracleAssessment.trueEvilCount)
                      }
                    >采用真实阵营基准</button>
                    <button
                      type="button"
                      className="primary-button"
                      disabled={!canUseSkill}
                      onClick={() => void sendOracleResult(oracleResultDraft)}
                    ><Send size={15} />确认并发送</button>
                  </div>
                  <small className="oracle-result-help">
                    可以输入任意非负整数；若不在当前规则范围内，再次确认时会标红，但上帝仍可强制发送。
                  </small>
                </div>
              ) : null}
              {currentRole.id === "town-crier" ? (
                <div className="night-skill-panel compact">
                  <div className="night-skill-panel-heading"><div className="night-skill-heading-title"><span><ScrollText size={14} />城镇公告员结果</span><small>核对上一白天是否有爪牙发起过提名</small></div></div>
                  <div className="night-player-choice"><Users size={14} /><span>{townCrierNominators.length ? `当天提名者：${townCrierNominators.map((player) => `${formatSeat(player.seat)} ${getRole(player.roleId).name}`).join("、")}` : "当天没有人发起提名"}</span></div>
                  <div className="night-skill-result-grid fortune-results">
                    <button className="secondary-button positive" disabled={!canUseSkill} onClick={() => void sendTownCrierResult(true)}>是<small>有爪牙提名</small></button>
                    <button className="secondary-button negative" disabled={!canUseSkill} onClick={() => void sendTownCrierResult(false)}>否<small>没有爪牙提名</small></button>
                  </div>
                </div>
              ) : null}
              {currentRole.id === "seamstress" ? (
                <div className="night-skill-panel compact">
                  <div className="night-skill-panel-heading"><div className="night-skill-heading-title"><span><Target size={14} />女裁缝查验</span><small>{currentRole.short}</small></div></div>
                  <div className={latestPlayerSkillChoice ? "night-player-choice" : "night-player-choice waiting"}><Target size={14} /><span>{latestPlayerSkillChoice ? `玩家已提交：${latestPlayerSkillChoice.summary}` : "等待玩家选择两名其他玩家"}</span></div>
                  <div className="night-skill-target-grid">
                    <CompactSelect value={skillTargets.first} onChange={(event) => setSkillTargets((current) => ({ ...current, first: event.target.value }))}>{singleTargetCandidates.map((player) => <option value={player.id} key={player.id} disabled={player.id === skillTargets.second}>{getNightPlayerLabel(player.id)}</option>)}</CompactSelect>
                    <CompactSelect value={skillTargets.second} onChange={(event) => setSkillTargets((current) => ({ ...current, second: event.target.value }))}>{singleTargetCandidates.map((player) => <option value={player.id} key={player.id} disabled={player.id === skillTargets.first}>{getNightPlayerLabel(player.id)}</option>)}</CompactSelect>
                  </div>
                  <div className="night-skill-result-grid fortune-results">
                    <button className="secondary-button positive" disabled={!canUseSkill || !pairTargetsReady} onClick={() => void sendSeamstressResult(true)}>相同</button>
                    <button className="secondary-button negative" disabled={!canUseSkill || !pairTargetsReady} onClick={() => void sendSeamstressResult(false)}>不同</button>
                  </div>
                </div>
              ) : null}
              {currentRole.id === "gossip" ? (
                <div className="night-skill-panel compact">
                  <div className="night-skill-panel-heading"><div className="night-skill-heading-title"><span><ScrollText size={14} />造谣声明结算</span><small>{currentRole.short}</small></div></div>
                  <div className={latestPlayerSkillChoice?.statement ? "night-player-choice" : "night-player-choice waiting"}><MessageSquareText size={14} /><span>{latestPlayerSkillChoice?.statement ?? "玩家尚未提交今天的公开声明"}</span></div>
                  <label className="night-skill-role-field"><span>声明为真时额外死亡</span><CompactSelect value={singleSkillTargetId} onChange={(event) => setSingleSkillTargetId(event.target.value)}>{singleTargetCandidates.map((player) => <option value={player.id} key={player.id}>{getNightPlayerLabel(player.id)}</option>)}</CompactSelect></label>
                  <div className="night-skill-result-grid fortune-results">
                    <button className="secondary-button negative" disabled={!canUseSkill || !latestPlayerSkillChoice?.statement} onClick={() => void resolveGossip(false)}>声明为假</button>
                    <button className="secondary-button positive" disabled={!canUseSkill || !latestPlayerSkillChoice?.statement || !singleSkillTargetId} onClick={() => void resolveGossip(true)}>声明为真·结算死亡</button>
                  </div>
                </div>
              ) : null}
              {currentRole.id === "barber" ? (
                <div className="night-skill-panel compact">
                  <div className="night-skill-panel-heading"><div className="night-skill-heading-title"><span><RotateCcw size={14} />理发师角色交换</span><small>由{barberDemon ? `${formatSeat(barberDemon.seat)} ${getRole(barberDemon.roleId).name}` : "存活恶魔"}决定</small></div></div>
                  {!barberDemon ? <div className="inline-error">没有存活恶魔可以发动理发师能力</div> : null}
                  <div className="night-skill-target-grid">
                    <CompactSelect value={skillTargets.first} onChange={(event) => setSkillTargets((current) => ({ ...current, first: event.target.value }))}>{barberSwapCandidates.map((player) => <option value={player.id} key={player.id} disabled={player.id === skillTargets.second}>{getNightPlayerLabel(player.id)}</option>)}</CompactSelect>
                    <CompactSelect value={skillTargets.second} onChange={(event) => setSkillTargets((current) => ({ ...current, second: event.target.value }))}>{barberSwapCandidates.map((player) => <option value={player.id} key={player.id} disabled={player.id === skillTargets.first}>{getNightPlayerLabel(player.id)}</option>)}</CompactSelect>
                  </div>
                  <div className="night-skill-result-grid fortune-results">
                    <button className="secondary-button negative" disabled={!canResolveBarber} onClick={() => void resolveBarberSwap(false)}>放弃交换</button>
                    <button className="secondary-button positive" disabled={!canResolveBarber || !barberDemon || !pairTargetsReady} onClick={() => void resolveBarberSwap(true)}>确认交换角色</button>
                  </div>
                </div>
              ) : null}
              {currentRole.id === "nightwatchman" ? (
                <div className="night-skill-panel">
                  <div className="night-skill-panel-heading"><div className="night-skill-heading-title"><span><Target size={14} />守夜人通知</span><small>{currentRole.short}</small></div></div>
                  <div className={latestPlayerSkillChoice ? "night-player-choice" : "night-player-choice waiting"}><Target size={14} /><span>{latestPlayerSkillChoice ? `玩家已提交：${latestPlayerSkillChoice.summary}` : "玩家尚未提交，可由上帝代选"}</span></div>
                  <div className="night-skill-single-row"><CompactSelect value={singleSkillTargetId} onChange={(event) => setSingleSkillTargetId(event.target.value)}>{singleTargetCandidates.map((player) => <option value={player.id} key={player.id}>{getNightPlayerLabel(player.id)}</option>)}</CompactSelect><button className="primary-button" disabled={!canUseSkill || !singleSkillTargetId} onClick={() => void sendNightwatchmanNotice()}><Send size={15} />{selectedPlayerHasNoShownAbility ? "仅回复该玩家" : "通知双方"}</button></div>
                </div>
              ) : null}
              {currentRole.id === "moonchild" || currentRole.id === "klutz" ? (
                <div className="night-skill-panel compact">
                  <div className="night-skill-panel-heading"><div className="night-skill-heading-title"><span><Target size={14} />{currentRole.name}判定</span><small>{currentRole.short}</small></div></div>
                  <div className={latestPlayerSkillChoice ? "night-player-choice" : "night-player-choice waiting"}><Target size={14} /><span>{latestPlayerSkillChoice ? `玩家已提交：${latestPlayerSkillChoice.summary}` : "等待玩家公开选择"}</span></div>
                  <div className="night-skill-result-grid fortune-results">
                    {currentRole.id === "moonchild" ? <><button className="secondary-button positive" disabled={!canUseSkill || !latestPlayerSkillChoice} onClick={() => sendAlignmentResult(true)}>善良·死亡</button><button className="secondary-button negative" disabled={!canUseSkill || !latestPlayerSkillChoice} onClick={() => sendAlignmentResult(false)}>非善良</button></> : <><button className="secondary-button negative" disabled={!canUseSkill || !latestPlayerSkillChoice} onClick={() => sendAlignmentResult(true)}>善良·继续</button><button className="secondary-button positive" disabled={!canUseSkill || !latestPlayerSkillChoice} onClick={() => sendAlignmentResult(false)}>邪恶·落败</button></>}
                  </div>
                </div>
              ) : null}
              {currentRole.id === "godfather" && state.round <= 1 ? (
                <div className="night-skill-panel compact">
                  <div className="night-skill-panel-heading"><div className="night-skill-heading-title"><span><ScrollText size={14} />教父首夜信息</span><small>向教父展示本局在场外来者</small></div></div>
                  <div className="demon-bluff-draft-roles">
                    {scriptOutsiderRoles.map((role) => (
                      <label className="night-player-choice" key={role.id}>
                        <input
                          type="checkbox"
                          checked={godfatherOutsiderRoleIds.includes(role.id)}
                          onChange={(event) =>
                            setGodfatherOutsiderRoleIds((current) =>
                              event.target.checked
                                ? [...new Set([...current, role.id])]
                                : current.filter((roleId) => roleId !== role.id),
                            )
                          }
                        />
                        <span>{role.name}</span>
                      </label>
                    ))}
                  </div>
                  {state.players.some((player) => player.roleId === "spy") ? <small>真实外来者已默认勾选；可额外勾选间谍本次登记的外来者身份。</small> : null}
                  <button className="primary-button night-skill-submit" disabled={!canUseSkill} onClick={() => void sendGodfatherOutsiderInfo()}><Send size={15} />校验并发送外来者信息</button>
                </div>
              ) : null}
              {!isDemonInfoAction && ["godfather", "pukka", "vigormortis", "nodashii", "vortox"].includes(currentRole.id) && !(currentRole.id === "godfather" && state.round <= 1) ? (
                <div className="night-skill-panel">
                  <div className="night-skill-panel-heading"><div className="night-skill-heading-title"><span><Target size={14} />{currentRole.name}{isNodashiiFirstNight ? "首夜中毒设置" : "本轮目标"}</span><small>{currentRole.short}</small></div></div>
                  {currentRole.id === "pukka" ? (
                    <div className="night-player-choice">
                      <Skull size={14} />
                      <span>
                        {previousPukkaTarget
                          ? `上一名中毒者：${getNightPlayerLabel(previousPukkaTarget.id)}；先放置新中毒，再结算该玩家死亡并恢复健康`
                          : state.round <= 1
                            ? "首夜没有上一名中毒者，只选择新的中毒目标"
                            : "未找到上一晚的普卡中毒记录，请手动核对后再发送"}
                      </span>
                    </div>
                  ) : null}
                  {currentRole.id === "godfather" ? (
                    <button className="secondary-button night-ravenkeeper-notify" disabled={!canUseSkill} onClick={() => void notifyGodfatherRevenge()}>
                      <Skull size={15} />
                      {sendingMode === "skill" ? "通知中" : godfatherRevengeNotified ? "再次通知教父" : "确认外来者死亡并通知"}
                    </button>
                  ) : null}
                  {!isNodashiiFirstNight ? <div className={latestPlayerSkillChoice ? "night-player-choice" : "night-player-choice waiting"}><Target size={14} /><span>{latestPlayerSkillChoice ? `玩家已提交：${latestPlayerSkillChoice.summary}` : currentRole.id === "godfather" ? godfatherRevengeNotified ? "已通知教父，等待玩家选择目标" : "仅在白天有外来者死亡时通知教父" : "玩家尚未提交，可由上帝代选"}</span></div> : null}
                  {currentRole.id === "nodashii" ? <div className="night-player-choice"><Biohazard size={14} /><span>当前中毒镇民：{nodashiiPoisonedPlayers.map((player) => `${formatSeat(player.seat)} ${getRole(player.roleId).name}`).join("、") || "未找到"}</span></div> : null}
                  {isNodashiiFirstNight ? <div className="night-host-only-note"><BookOpen size={14} /><span>仅保存到主持人魔典；不会唤醒玩家，也不会把中毒座位发送给诺-达鲷。</span></div> : null}
                  {["nodashii", "vigormortis"].includes(currentRole.id) && state.players.some((player) => player.roleId === "spy") ? <label className="night-player-choice"><input type="checkbox" checked={registerSpyAsTownsfolkForAdjacency} onChange={(event) => setRegisterSpyAsTownsfolkForAdjacency(event.target.checked)} /><span>本次邻接判定将间谍登记为镇民</span></label> : null}
                  {currentRole.id === "vigormortis" && getRole(state.players.find((player) => player.id === singleSkillTargetId)?.roleId ?? "").team === "爪牙" ? <><label className="night-player-choice"><input type="checkbox" checked={vigormortisKillConfirmed} onChange={(event) => setVigormortisKillConfirmed(event.target.checked)} /><span>确认该爪牙实际因本次攻击死亡，并在死亡后保留能力</span></label>{vigormortisKillConfirmed ? <label className="night-skill-role-field"><span>中毒镇民</span><CompactSelect value={skillTargets.second} onChange={(event) => setSkillTargets((current) => ({...current, second: event.target.value}))}>{vigormortisPoisonCandidates.map((player) => <option value={player.id} key={player.id}>{getNightPlayerLabel(player.id)}</option>)}</CompactSelect></label> : null}</> : null}
                  {isNodashiiFirstNight ? <button className="primary-button night-skill-submit" disabled={!currentAction?.canAct || sending || !nodashiiPoisonedPlayers.length} onClick={() => void sendNodashiiPoisonSetup()}><Check size={15} />保存主持标记</button> : <div className="night-skill-single-row"><CompactSelect value={singleSkillTargetId} disabled={currentRole.id === "godfather" && !latestPlayerSkillChoice} onChange={(event) => setSingleSkillTargetId(event.target.value)}>{singleTargetCandidates.map((player) => <option value={player.id} key={player.id}>{getNightPlayerLabel(player.id)}</option>)}</CompactSelect><button className="primary-button" disabled={!canUseSingleTargetSkill || !singleSkillTargetId || (currentRole.id === "godfather" && (!godfatherRevengeNotified || !latestPlayerSkillChoice))} onClick={sendSingleTargetSkill}><Send size={15} />确认并发送</button></div>}
                </div>
              ) : null}
              {currentRole.id === "marionette" ? (
                <div className="night-skill-panel compact">
                  <div className="night-skill-panel-heading"><div className="night-skill-heading-title"><span><Skull size={14} />告知恶魔</span><small>此消息不会发送给提线木偶本人</small></div></div>
                  <div className="night-skill-single-row"><CompactSelect value={singleSkillTargetId} onChange={(event) => setSingleSkillTargetId(event.target.value)}>{state.players.filter((player) => getRole(player.roleId).team === "恶魔").map((player) => <option value={player.id} key={player.id}>{getNightPlayerLabel(player.id)}</option>)}</CompactSelect><button className="primary-button" disabled={sending || !singleSkillTargetId} onClick={sendMarionetteNotice}><Send size={15} />发送给恶魔</button></div>
                </div>
              ) : null}
              {currentRole.id === "fortune-teller" ? (
                <div className="night-skill-panel">
                  <div className="night-skill-panel-heading">
                    <div className="night-skill-heading-title">
                      <span>
                        <Target size={14} />
                        占卜师本晚查验
                      </span>
                      <small>{currentRole.short}</small>
                    </div>
                  </div>
                  {latestPlayerSkillChoice ? (
                    <div className="night-player-choice">
                      <Check size={14} />
                      <span>
                        玩家已选择：
                        {getNightPlayerLabel(skillTargets.first)}、
                        {getNightPlayerLabel(skillTargets.second)}
                      </span>
                    </div>
                  ) : (
                    <div className="night-player-choice waiting">
                      <Target size={14} />
                      <span>玩家尚未提交，本次可由上帝代选</span>
                    </div>
                  )}
                  <div className="night-skill-target-grid">
                    <CompactSelect
                      value={skillTargets.first}
                      disabled={sending}
                      onChange={(event) =>
                        setSkillTargets((current) => ({
                          ...current,
                          first: event.target.value,
                        }))
                      }
                      aria-label="占卜师第一名查验玩家"
                    >
                      {fortuneTellerCandidates.map((player) => (
                        <option
                          value={player.id}
                          key={player.id}
                          disabled={player.id === skillTargets.second}
                        >
                          {getNightPlayerLabel(player.id)}
                        </option>
                      ))}
                    </CompactSelect>
                    <CompactSelect
                      value={skillTargets.second}
                      disabled={sending}
                      onChange={(event) =>
                        setSkillTargets((current) => ({
                          ...current,
                          second: event.target.value,
                        }))
                      }
                      aria-label="占卜师第二名查验玩家"
                    >
                      {fortuneTellerCandidates.map((player) => (
                        <option
                          value={player.id}
                          key={player.id}
                          disabled={player.id === skillTargets.first}
                        >
                          {getNightPlayerLabel(player.id)}
                        </option>
                      ))}
                    </CompactSelect>
                  </div>
                  <div className="night-skill-result-grid fortune-results">
                    <button
                      className="secondary-button positive"
                      disabled={!canUseSkill || !pairTargetsReady}
                      onClick={() => sendFortuneTellerResult(true)}
                    >
                      是
                      <small>有恶魔</small>
                    </button>
                    <button
                      className="secondary-button negative"
                      disabled={!canUseSkill || !pairTargetsReady}
                      onClick={() => sendFortuneTellerResult(false)}
                    >
                      否
                      <small>无恶魔</small>
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
            </section>

            {!currentAction?.setupOnly ? <section className="night-message-chat">
              <div className="night-message-chat-header">
                <div className="night-message-heading">
                  <MessageSquareText size={20} />
                  <div>
                    <p className="eyebrow">PRIVATE NIGHT MESSAGE</p>
                    <h3>发送夜间信息</h3>
                  </div>
                </div>
                <label className="night-chat-recipient">
                  <span className="night-chat-recipient-label">
                    <span>对话玩家</span>
                    <b>{currentRole.name}</b>
                  </span>
                  <CompactSelect
                    value={targetPlayerId}
                    onChange={(event) => setTargetPlayerId(event.target.value)}
                    disabled={!rolePlayers.length || sending}
                  >
                    {rolePlayers.map((player) => {
                      const roomPlayer = roomPlayersById.get(player.id);
                      const roleName = getRole(player.roleId).name;
                      const playerName =
                        roomPlayer?.is_claimed && roomPlayer.name
                          ? roomPlayer.name
                          : "未入座";
                      return (
                        <option key={player.id} value={player.id}>
                          {formatSeat(player.seat)}
                          {` · ${playerName} · ${roleName}`}
                        </option>
                      );
                    })}
                  </CompactSelect>
                </label>
              </div>

            {conversation.length ? (
              <div className="night-chat-timeline" ref={timelineRef}>
                {conversation.map((message) => (
                  <article
                    className={`host-chat-message ${message.direction}`}
                    key={`${message.direction}-${message.id}`}
                  >
                    <span className="host-chat-avatar" aria-hidden="true">
                      {message.avatar}
                    </span>
                    <div className="host-chat-message-content">
                      <div className="host-chat-message-meta">
                        <span>{message.label}</span>
                        <time>
                          {new Date(message.created_at).toLocaleString("zh-CN", {
                            month: "numeric",
                            day: "numeric",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </time>
                      </div>
                      <div className="host-chat-bubble">
                        <p>{message.body}</p>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <div className="night-chat-empty">
                <MessageSquareText size={24} />
                <strong>暂无聊天记录</strong>
                <span>你和该玩家发送的信息会显示在这里</span>
              </div>
            )}

            <div className="night-chat-composer">
              <textarea
                value={messageBody}
                onChange={(event) => setMessageBody(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    void submitMessage();
                  }
                }}
                placeholder={
                  selectedRoomPlayer?.is_claimed
                    ? `发送信息给${selectedPlayerName}`
                    : "该玩家入座后即可发送"
                }
                maxLength={500}
                rows={2}
                disabled={!selectedRoomPlayer?.is_claimed || sending}
              />
              <div className="night-chat-composer-footer">
                <span>
                  {!room
                    ? "请先在魔典页创建共享房间"
                    : !selectedRoomPlayer?.is_claimed
                      ? "该座位入座后才可接收"
                      : `${messageBody.length}/500`}
                </span>
                <div className="night-chat-actions">
                  <button
                    className="primary-button night-send-button"
                    disabled={!canSend}
                    onClick={() => void submitMessage()}
                  >
                    <Send size={15} />
                    {sendingMode === "message" ? "发送中" : "发送"}
                  </button>
                </div>
              </div>
              {sendError ? <div className="inline-error">{sendError}</div> : null}
            </div>
            </section> : null}
          </>
        ) : null}
      </section>
      {skillResultConfirmation ? (
        <div
          className="skill-confirm-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              closeSkillResultConfirmation(false);
            }
          }}
        >
          <section
            className="skill-confirm-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="skill-confirm-title"
          >
            <header className="skill-confirm-header">
              <span
                className={`skill-confirm-icon${
                  skillResultConfirmation.mismatch ? " mismatch" : ""
                }`}
                aria-hidden="true"
              >
                <AlertTriangle size={21} />
              </span>
              <div>
                <p className="eyebrow">SKILL RESULT CHECK</p>
                <h3 id="skill-confirm-title">
                  {skillResultConfirmation.title}
                </h3>
              </div>
            </header>
            <div className="skill-confirm-content">
              <p className="skill-confirm-recipient">
                接收玩家：<strong>{skillResultConfirmation.recipient}</strong>
              </p>
              <div className="skill-confirm-send-lines">
                {skillResultConfirmation.sendLines.map((line) => (
                  <p key={line}>{line}</p>
                ))}
              </div>
              <div
                className={`skill-confirm-judgement${
                  skillResultConfirmation.mismatch ? " mismatch" : ""
                }`}
              >
                <AlertTriangle size={18} aria-hidden="true" />
                <div>
                  <strong>{skillResultConfirmation.judgement}</strong>
                  <span>实际基准：{skillResultConfirmation.baseline}</span>
                </div>
              </div>
              {skillResultConfirmation.issueLines.map((line) => (
                <p className="skill-confirm-note" key={line}>
                  {line}
                </p>
              ))}
              {skillResultConfirmation.caveatLines.map((line) => (
                <p className="skill-confirm-note caveat" key={line}>
                  {line}
                </p>
              ))}
              <p className="skill-confirm-question">仍要发送吗？</p>
            </div>
            <footer className="skill-confirm-actions">
              <button
                className="secondary-button"
                onClick={() => closeSkillResultConfirmation(false)}
              >
                取消
              </button>
              <button
                className="primary-button"
                onClick={() => closeSkillResultConfirmation(true)}
              >
                仍要发送
              </button>
            </footer>
          </section>
        </div>
      ) : null}
    </div>
  );
}

function HostMessagesPanel({
  state,
  room,
  roomPlayers,
  nightMessages,
  playerMessages,
  unreadPlayerMessages,
  onReadPlayerMessages,
  onSendMessage,
}: {
  state: GameState;
  room: SharedRoom | null;
  roomPlayers: PublicRoomPlayer[];
  nightMessages: NightMessage[];
  playerMessages: PlayerMessage[];
  unreadPlayerMessages: PlayerMessage[];
  onReadPlayerMessages: (playerId: string) => void;
  onSendMessage: (message: {
    playerId: string;
    roleId: string;
    body: string;
  }) => Promise<void>;
}) {
  const [selectedConversationId, setSelectedConversationId] = useState("");
  const [messageBody, setMessageBody] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState("");
  const timelineRef = useRef<HTMLDivElement>(null);
  const roomPlayersById = useMemo(
    () => new Map(roomPlayers.map((player) => [player.id, player])),
    [roomPlayers],
  );
  const availablePlayers = useMemo(
    () =>
      [...state.players]
        .sort((left, right) => left.seat - right.seat)
        .map((player) => ({
          player,
          roomPlayer: roomPlayersById.get(player.id),
        })),
    [roomPlayersById, state.players],
  );
  const selectedPlayerId = selectedConversationId;


  useEffect(() => {
    if (
      availablePlayers.some(
        ({ player }) => player.id === selectedConversationId,
      )
    ) {
      return;
    }
    const latestMessage = [
      ...unreadPlayerMessages,
      ...nightMessages,
      ...playerMessages,
    ].sort(
      (left, right) =>
        new Date(right.created_at).getTime() -
        new Date(left.created_at).getTime(),
    )[0];
    const firstClaimed = availablePlayers.find(
      ({ roomPlayer }) => roomPlayer?.is_claimed,
    );
    const latestAvailablePlayer = latestMessage
      ? availablePlayers.find(
          ({ player }) => player.id === latestMessage.player_id,
        )
      : undefined;
    setSelectedConversationId(
      latestAvailablePlayer?.player.id ??
        firstClaimed?.player.id ??
        availablePlayers[0]?.player.id ??
        "",
    );
  }, [
    availablePlayers,
    nightMessages,
    playerMessages,
    selectedConversationId,
    unreadPlayerMessages,
  ]);

  const latestByPlayer = useMemo(() => {
    const latest = new Map<
      string,
      { body: string; createdAt: string; direction: "incoming" | "outgoing" }
    >();
    [...nightMessages.map((message) => ({ ...message, direction: "outgoing" as const })),
          ...playerMessages.map((message) => ({ ...message, direction: "incoming" as const }))]
      .sort(
        (left, right) =>
          new Date(right.created_at).getTime() -
          new Date(left.created_at).getTime(),
      )
      .forEach((message) => {
        if (!latest.has(message.player_id)) {
          latest.set(message.player_id, {
            body:
              message.direction === "outgoing"
                ? parseDemonBluffMessage(message.body)
                  ? "3 个不在场身份"
                  : getNightMessageDisplayBody(message.body)
                : getPlayerMessageDisplayBody(message.body),
            createdAt: message.created_at,
            direction: message.direction,
          });
        }
      });
    return latest;
  }, [nightMessages, playerMessages]);

  const incomingCountByPlayer = useMemo(() => {
    const counts = new Map<string, number>();
    unreadPlayerMessages.forEach((message) => {
      counts.set(message.player_id, (counts.get(message.player_id) ?? 0) + 1);
    });
    return counts;
  }, [unreadPlayerMessages]);

  const conversationPlayers = useMemo(
    () =>
      [...availablePlayers].sort((left, right) => {
        const leftLatest = latestByPlayer.get(left.player.id);
        const rightLatest = latestByPlayer.get(right.player.id);
        if (leftLatest && rightLatest) {
          return (
            new Date(rightLatest.createdAt).getTime() -
            new Date(leftLatest.createdAt).getTime()
          );
        }
        if (leftLatest) return -1;
        if (rightLatest) return 1;
        if (
          Boolean(left.roomPlayer?.is_claimed) !==
          Boolean(right.roomPlayer?.is_claimed)
        ) {
          return left.roomPlayer?.is_claimed ? -1 : 1;
        }
        return left.player.seat - right.player.seat;
      }),
    [availablePlayers, latestByPlayer],
  );

  const selectedEntry = availablePlayers.find(
    ({ player }) => player.id === selectedPlayerId,
  );
  const selectedPlayer = selectedEntry?.player;
  const selectedRoomPlayer = selectedEntry?.roomPlayer;
  const selectedRole = selectedPlayer ? getRole(selectedPlayer.roleId) : null;
  const selectedSenderName =
    selectedRoomPlayer?.name ||
    (selectedPlayer
      ? formatSeat(selectedPlayer.seat)
      : "玩家");
  const playerTimeline = [
    ...nightMessages
      .filter((message) => message.player_id === selectedPlayerId)
      .map((message) => {
        const skillBody = getRoleSkillMessage(message.body);
        const demonBluffRoleIds = parseDemonBluffMessage(message.body);
        return {
          ...message,
          body: getNightMessageDisplayBody(message.body),
          direction: "outgoing" as const,
          label: `上帝 · ${getGameStageLabel("夜晚", message.round)} · ${getRole(message.role_id).name}${demonBluffRoleIds ? " · 不在场身份" : skillBody ? " · 技能" : ""}`,
          avatar: "上",
          demonBluffRoleIds,
        };
      }),
    ...playerMessages
      .filter((message) => message.player_id === selectedPlayerId)
      .map((message) => {
        const skillChoice = parsePlayerSkillChoiceMessage(message.body);
        return {
          ...message,
          body: getPlayerMessageDisplayBody(message.body),
          direction: "incoming" as const,
          label: `${selectedSenderName} · 第 ${message.round} 回合${skillChoice ? " · 技能选择" : ""}`,
          avatar: selectedPlayer
            ? formatSeat(selectedPlayer.seat)
            : "未知",
          demonBluffRoleIds: null,
        };
      }),
  ];
  const timeline = playerTimeline.sort(
    (left, right) =>
      new Date(left.created_at).getTime() -
      new Date(right.created_at).getTime(),
  );
  const latestMessageKey = timeline.length
    ? `${selectedConversationId}-${timeline[timeline.length - 1].direction}-${timeline[timeline.length - 1].id}`
    : selectedConversationId;

  useEffect(() => {
    const timelineElement = timelineRef.current;
    if (!timelineElement) return;
    const frame = requestAnimationFrame(() => {
      timelineElement.scrollTop = timelineElement.scrollHeight;
    });
    return () => cancelAnimationFrame(frame);
  }, [latestMessageKey]);

  useEffect(() => {
    if (
      selectedPlayerId &&
      unreadPlayerMessages.some(
        (message) => message.player_id === selectedPlayerId,
      )
    ) {
      onReadPlayerMessages(selectedPlayerId);
    }
  }, [
    onReadPlayerMessages,
    selectedPlayerId,
    unreadPlayerMessages,
  ]);

  const canSend =
    Boolean(room) &&
    Boolean(selectedPlayer) &&
    Boolean(selectedRoomPlayer?.is_claimed) &&
    Boolean(messageBody.trim()) &&
    !sending;

  const submitMessage = async () => {
    if (!canSend) return;
    setSending(true);
    setSendError("");
    try {
      if (selectedPlayer) {
        await onSendMessage({
          playerId: selectedPlayer.id,
          roleId: getPlayerVisibleRoleId(
            selectedPlayer.roleId,
            selectedPlayer.drunkRoleId,
          ),
          body: messageBody.trim(),
        });
      }
      setMessageBody("");
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : "";
      setSendError(
        /claimed player/i.test(message)
          ? "该玩家尚未入座，暂时无法接收信息"
          : /function|night_messages|schema cache/i.test(message)
            ? "消息数据库尚未配置"
            : "发送失败，请稍后重试",
      );
    } finally {
      setSending(false);
    }
  };


  if (!room) {
    return (
      <section className="host-messages-empty">
        <div className="empty-glyph">
          <MessageSquareText size={26} />
        </div>
        <h2>请先创建共享房间</h2>
        <p>创建房间并让玩家入座后，可以在这里集中查看和回复所有私密消息。</p>
      </section>
    );
  }

  return (
    <section className="host-messages-page">
      <aside className="host-conversation-list">
        <div className="host-conversation-heading">
          <div>
            <p className="eyebrow">PLAYER CHAT</p>
            <h2>玩家消息</h2>
          </div>
          <strong>{unreadPlayerMessages.length}</strong>
        </div>
        <div className="host-player-tabs">
          {conversationPlayers.map(({ player, roomPlayer }) => {
            const latest = latestByPlayer.get(player.id);
            const incomingCount = incomingCountByPlayer.get(player.id) ?? 0;
            const playerLabel =
              roomPlayer?.name ||
              (latest
                ? formatSeat(player.seat)
                : "等待玩家入座");
            return (
              <button
                className={player.id === selectedPlayerId ? "active" : ""}
                key={player.id}
                onClick={() => {
                  setSelectedConversationId(player.id);
                  setMessageBody("");
                  setSendError("");
                }}
              >
                <span className="host-player-seat">
                  {formatSeat(player.seat)} · {getRole(player.roleId).name}
                </span>
                <span className="host-player-summary">
                  <strong>{playerLabel}</strong>
                  <small>
                    {latest
                      ? `${latest.direction === "outgoing" ? "我：" : ""}${latest.body}`
                      : "暂无消息"}
                  </small>
                </span>
                {incomingCount ? (
                  <span className="host-player-count">{incomingCount}</span>
                ) : null}
              </button>
            );
          })}
        </div>
      </aside>

      <div className="host-chat-panel">
        {selectedPlayer && selectedRole ? (
          <>
            <header className="host-chat-header">
              <div className={`host-chat-role ${teamLabels[selectedRole.team]}`}>
                <RoleIcon roleId={selectedRole.id} size={24} />
              </div>
              <div>
                <h3>{selectedRoomPlayer?.name || formatSeat(selectedPlayer.seat)}</h3>
                <p>
                  {formatSeat(selectedPlayer.seat)} ·{" "}
                  {selectedRole.name} ·{" "}
                  {selectedRoomPlayer?.is_claimed ? "已入座" : "未入座"}
                </p>
              </div>
            </header>


            {timeline.length ? (
              <div className="host-chat-timeline" ref={timelineRef}>
                {timeline.map((message) => (
                  <article
                    className={`host-chat-message ${message.direction}`}
                    key={`${message.direction}-${message.id}`}
                  >
                    <span className="host-chat-avatar" aria-hidden="true">
                      {message.avatar}
                    </span>
                    <div className="host-chat-message-content">
                      <div className="host-chat-message-meta">
                        <span>{message.label}</span>
                        <time>
                          {new Date(message.created_at).toLocaleString("zh-CN", {
                            month: "numeric",
                            day: "numeric",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </time>
                      </div>
                      <div className="host-chat-bubble">
                        {message.demonBluffRoleIds ? (
                          <DemonBluffMessage
                            roleIds={message.demonBluffRoleIds}
                          />
                        ) : (
                          <p>{message.body}</p>
                        )}
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <div className="host-chat-no-messages">
                <MessageSquareText size={24} />
                <h3>暂无聊天记录</h3>
                <p>
                  玩家来信和你发送的信息会按时间显示在这里。
                </p>
              </div>
            )}

            <div className="host-chat-composer">
              <textarea
                value={messageBody}
                onChange={(event) => setMessageBody(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    void submitMessage();
                  }
                }}
                placeholder={
                  selectedRoomPlayer?.is_claimed
                    ? "回复该玩家"
                    : "该玩家入座后即可发送"
                }
                maxLength={500}
                rows={2}
                disabled={!selectedRoomPlayer?.is_claimed || sending}
              />
              <div className="host-chat-composer-footer">
                <span>{messageBody.length}/500</span>
                <button
                  className="primary-button"
                  disabled={!canSend}
                  onClick={() => void submitMessage()}
                >
                  <Send size={14} />
                  {sending ? "发送中" : "发送"}
                </button>
              </div>
              {sendError ? <div className="inline-error">{sendError}</div> : null}
            </div>
          </>
        ) : (
          <div className="host-chat-no-messages">
            <Users size={25} />
            <h3>暂无座位</h3>
            <p>先在魔典中添加玩家座位。</p>
          </div>
        )}
      </div>
    </section>
  );
}

function ScriptPanel({
  scriptId,
  roleFilter,
  onSelectScript,
  onFilter,
}: {
  scriptId: string;
  roleFilter: string;
  onSelectScript: (id: string) => void;
  onFilter: (value: string) => void;
}) {
  const scriptRoles = getScriptRoles(scriptId);
  const filteredRoles = scriptRoles.filter((role) => {
    const query = roleFilter.trim().toLowerCase();
    return !query || `${role.name}${role.team}${role.short}`.toLowerCase().includes(query);
  });
  return (
    <div className="script-layout">
      <section className="script-main">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">SCRIPT LIBRARY</p>
            <h2>选择今晚的剧本</h2>
          </div>
        </div>
        <div className="script-cards">
          {scripts.map((script) => (
            <button
              className={script.id === scriptId ? "script-card selected" : "script-card"}
              key={script.id}
              onClick={() => onSelectScript(script.id)}
            >
              <div className="script-card-top">
                <span className="script-icon"><ScrollText size={21} /></span>
                {script.id === scriptId ? <span className="selected-mark"><Check size={13} /></span> : null}
              </div>
              <strong>{script.name}</strong>
              <span>{script.subtitle}</span>
              <small>{script.description}</small>
            </button>
          ))}
        </div>
        <div className="role-library-heading">
          <div>
            <p className="eyebrow">ROLE LIBRARY</p>
            <h3>角色速查</h3>
          </div>
          <input value={roleFilter} onChange={(event) => onFilter(event.target.value)} placeholder="搜索角色…" aria-label="搜索角色" />
        </div>
        <div className="role-table">
          {filteredRoles.map((role) => (
            <a
              className="role-row role-row-link"
              href={getRoleDetailsUrl(role)}
              key={role.id}
              target="_blank"
              rel="noreferrer"
              title={`查看${role.name}的详细说明`}
              aria-label={`查看${role.name}的详细说明`}
            >
              <span className={`mini-role-icon ${teamLabels[role.team]}`}>
                <RoleIcon roleId={role.id} size={16} />
              </span>
              <strong>{role.name}</strong>
              <span className={`team-label ${teamLabels[role.team]}`}>{role.team}</span>
              <p>{role.short}</p>
              <ExternalLink className="role-details-icon" size={13} aria-hidden="true" />
            </a>
          ))}
        </div>
      </section>
      <aside className="script-aside">
        <div className="script-aside-seal">钟</div>
        <p className="eyebrow">ABOUT THIS GRIMOIRE</p>
        <h3>一张桌子，一本魔典。</h3>
        <p>这是主持人自己的操作台。本机自动保存，也可以创建共享房间向玩家安全发送身份。</p>
        <div className="script-aside-points">
          <span><Check size={14} />角色与座位</span>
          <span><Check size={14} />夜晚行动顺序</span>
          <span><Check size={14} />私密主持备注</span>
        </div>
      </aside>
    </div>
  );
}

export default App;
