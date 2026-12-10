/**
 * tools/index.js — 工具清单（唯一注册入口）
 *
 * 加一个工具 = 加一行 + 在名字表里加一个名字。
 * 两个清单必须等长（有测试守着），防止「写了工具忘了注册」。
 *
 * @module dsh-bnnbot/tools
 */

import { makeListDataTool } from './list-data.js';
import { makeReadPointsTool } from './read-points.js';
import { makeReadBirthdayTool } from './read-birthday.js';
import { makeReadPeopleTool } from './read-people.js';
import { makeReadMemoryTool } from './read-memory.js';
import { makeReadChronicleTool } from './read-chronicle.js';
import { makeReadDiaryTool } from './read-diary.js';
import { makeReadHistoryTool } from './read-history.js';
import { makeReadLifeTool } from './read-life.js';
import { makePlayCheckinTool } from './play-checkin.js';
import { makePlayFortuneTool } from './play-fortune.js';
import { makePlayRpsTool } from './play-rps.js';
import { makePlayDiceTool } from './play-dice.js';
import { makeReadLeaderboardTool } from './read-leaderboard.js';
import { makeReadMoodTool } from './read-mood.js';
import { makeReadRelationTool } from './read-relation.js';
import { makeReadPairingTool } from './read-pairing.js';
import { makeWriteMemoryTool } from './write-memory.js';
import { makeDataMaintenanceTool } from './data-maintenance.js';
import { makeWriteBirthdayAddTool } from './write-birthday-add.js';
import { makeWriteBirthdayRemoveTool } from './write-birthday-remove.js';
import { makeManageTasksTool } from './manage-tasks.js';
import { makePlayPairingTool } from './play-pairing.js';
import { makePlayLotteryTool } from './play-lottery.js';
import { makeReadSlangTool } from './read-slang.js';
import { makeReadMemoirTool } from './read-memoir.js';
import { makeWritePeopleMemoTool } from './write-people-memo.js';
import { makeReadMembersTool } from './read-members.js';
import { makeReadTasteTool } from './read-taste.js';
import { makeReadOnThisDayTool } from './read-on-this-day.js';
import { makeReadStatusTool } from './read-status.js';
import { makeDataSelfCheckTool } from './data-self-check.js';

/** 只读工具（模型可调，不写盘）。 */
export const READ_TOOL_NAMES = Object.freeze([
  'list_data',
  'read_points',
  'read_birthday',
  'read_people',
  'read_memory',
  'read_chronicle',
  'read_diary',
  'read_history',
  'read_life',
  'read_leaderboard',
  'read_mood',
  'read_relation',
  'read_pairing',
  'read_slang',
  'read_memoir',
  'read_on_this_day',
  'read_status',
  'read_self_check',
  'read_members',
  'read_taste',
  'write_people_memo',
]);

/** 写工具（会改磁盘）。 */
export const WRITE_TOOL_NAMES = Object.freeze([
  'play_checkin',
  'play_fortune',
  'play_rps',
  'play_dice',
  'write_memory',
  'write_birthday_add',
  'write_birthday_remove',
  'data_maintenance',
  'play_pairing',
  'play_lottery',
  'data_tasks',
]);

/** 全部工具名。 */
export const ALL_TOOL_NAMES = Object.freeze([...READ_TOOL_NAMES, ...WRITE_TOOL_NAMES]);

/**
 * 全部工具工厂。注册时逐个调用并交给 ctx.tools.register。
 *
 * @type {ReadonlyArray<{make:(deps:object)=>object, write:boolean}>}
 */
export const TOOL_MAKERS = Object.freeze([
  { make: makeListDataTool, write: false },
  { make: makeReadPointsTool, write: false },
  { make: makeReadBirthdayTool, write: false },
  { make: makeReadPeopleTool, write: false },
  { make: makeReadMemoryTool, write: false },
  { make: makeReadChronicleTool, write: false },
  { make: makeReadDiaryTool, write: false },
  { make: makeReadHistoryTool, write: false },
  { make: makeReadLifeTool, write: false },
  { make: makePlayCheckinTool, write: true },
  { make: makePlayFortuneTool, write: true },
  { make: makePlayRpsTool, write: true },
  { make: makePlayDiceTool, write: true },
  { make: makeReadLeaderboardTool, write: false },
  { make: makeReadMoodTool, write: false },
  { make: makeReadRelationTool, write: false },
  { make: makeReadPairingTool, write: false },
  { make: makeReadSlangTool, write: false },
  { make: makeReadMemoirTool, write: false },
  { make: makeReadOnThisDayTool, write: false },
  { make: makeReadStatusTool, write: false },
  { make: makeDataSelfCheckTool, write: false },
  { make: makeReadMembersTool, write: false },
  { make: makeReadTasteTool, write: false },
  { make: makeWritePeopleMemoTool, write: true },
  { make: makeWriteMemoryTool, write: true },
  { make: makeWriteBirthdayAddTool, write: true },
  { make: makeWriteBirthdayRemoveTool, write: true },
  { make: makeDataMaintenanceTool, write: true },
  { make: makePlayPairingTool, write: true },
  { make: makePlayLotteryTool, write: true },
  { make: makeManageTasksTool, write: true },
]);
