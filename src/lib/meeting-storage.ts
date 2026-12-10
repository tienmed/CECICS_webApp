import type { MeetingMinutesRecord, MeetingTaskRecord } from '@/core/types';
import { readJsonArrayFile, resolveLocalDataPath, writeJsonFileAtomic } from './storage';

const MINUTES_FILE = resolveLocalDataPath(['data', 'meeting_minutes.json']);
const TASKS_FILE = resolveLocalDataPath(['data', 'meeting_tasks.json']);

export function getStoredMeetingMinutes(): MeetingMinutesRecord[] {
  return readJsonArrayFile<MeetingMinutesRecord>(MINUTES_FILE, 'meeting-storage');
}

export function saveStoredMeetingMinutes(minutes: MeetingMinutesRecord[]): void {
  writeJsonFileAtomic(MINUTES_FILE, minutes, { softFail: true, logTag: 'meeting-storage' });
}

export function getStoredMeetingTasks(): MeetingTaskRecord[] {
  return readJsonArrayFile<MeetingTaskRecord>(TASKS_FILE, 'meeting-storage');
}

export function saveStoredMeetingTasks(tasks: MeetingTaskRecord[]): void {
  writeJsonFileAtomic(TASKS_FILE, tasks, { softFail: true, logTag: 'meeting-storage' });
}
